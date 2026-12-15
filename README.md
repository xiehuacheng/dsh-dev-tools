# @orange/dsh-dev-tools

> 这个仓库已并入 [`dsh-plugins`](https://github.com/xiehuacheng/dsh-plugins) monorepo，新位置：[`packages/dsh-dev-tools`](https://github.com/xiehuacheng/dsh-plugins/tree/main/packages/dsh-dev-tools)。

三件工具：**快捷提示词** + **备忘录**（`dev` 模式的输入框工具），以及**失败重试**（所有模式都有）。

装到 profile 之后，composer 工具栏里（输入框卡片内部）会多出两个入口：左边是提示词库，右边是备忘录。两者都属于 `dev` 模式，但各自独立——`dev` 模式本身不依赖这个包。

失败重试不属于 `dev` 模式：它挂在聊天记录里的「本轮运行失败」那一行上，任何模式都可能遇到提供方抽风，而那正是另外两个工具帮不上忙的时刻。

![失败重试按钮](docs/retry-row.png)

## 这个包里有什么

| 位置 | 内容 |
|---|---|
| `cordis.patch.yml` | 两条 compose 行：`dev-tools`（本包宿主半边）和 `preset-dev`（`dev` 模式本体） |
| `src/index.js` | 宿主半边：只声明 `Config` schema，不注册任何服务或工具 |
| `src/client/index.js` | 浏览器半边：`conversation.input.left` / `.right` 两个入口 + `conversation.chat.node` 的 `turn-error` 行 |

`preset-dev` 的 `plugins` 列表逐字复制自随部署发布的 `cordis` preset（创造模式），所以 `dev` 保留运行时检查、插件实验和 preset 创作指导，不向 agent 平面添加任何东西。

窄屏（≤768px）下这两个入口只显示图标：手机上的输入框工具栏放不下两段文字，而多出来的文字会把工具栏挤成第二行、吃掉约 40px 的对话高度。标签节点仍在可访问性树里（视觉隐藏），名称与点按区域不变；桌面端保持「图标 + 文字」。

## 数据存在哪

宿主半边声明了一个 schemastery schema，而本部署的 settings 通道是**由 profile patch 支撑**的（`@deepseek-ai/dsh-settings` 的 provider 就是 `configEditor`）。因此挂载这行之后，浏览器可以通过 `remote.settings` 读写 `dev-tools` 这个命名空间，数据落在：

```
~/.dsh/profiles/web/cordis.patch.yml   →   dev-tools.config
```

两点容易写错，改动 schema 时注意：

- `Config` 必须是**带 `toJSON()` 的 schemastery schema**。settings 服务只认这一种形状，用 `~standard` 校验对象能正常挂载，但永远不会出现在 settings 通道上。
- 浏览器要写的字段**必须标 `.volatile()`**。settings 表单只由 volatile 路径构建，写非 volatile 路径会被拒绝；而一个 volatile 字段都没有的 schema 会被 `describe()` 整个丢掉。

### 两种存储形状，故意不一样

- **`prompts`** —— 一个平铺数组，所有会话共享，整体写回。
- **`memos`** —— 以**项目**（会话的工作目录 `cwd`）为键的 dict。备忘录属于你正在做的那件事，而不属于某一次对话：同一个目录下的所有会话读写同一条记录。

备忘录用的是**按路径寻址的写入**（`mutate` + `['memos', <cwd>]`），而不是整体写回 memos map。这个区别是必须的：路径 op 针对**已存储**的 section 求值，所以写一个项目不会覆盖另一个项目的记录——整体写回在多个会话几乎同时写入时就会丢数据。

## 改 schema 之后必须重启 DSH

**宿主半边（`src/index.js`）只在 profile 启动时加载一次**，HMR 只重载浏览器那一半。所以改完 schema 后不重启，跑着的进程仍然是旧 schema：客户端会拿去写新字段，而宿主按旧 schema 校验并拒绝。

这个坑踩过一次，表现是备忘录写入报：

```
Config field "memos.<cwd>" is not volatile
```

一句话看不出病因——schema 里 `memos` 明明是 `.volatile()` 的。原因是运行中的进程里根本没有 `memos` 这个字段，路径校验在**旧的 schema** 上走到一半就失败了。

现在客户端会自己发现这件事：`describe()` 返回的命名空间值**总是带上每个已声明字段**（空的 `memos` 也会以 `{}` 出现），所以缺字段就说明宿主是旧版本。此时备忘录面板会直接说明「重启 DSH」，并禁止编辑，而不是把注定失败的写入发出去再显示服务端的原话。快捷提示词不受影响，继续可用。

## 处理临时实例的硬规则

端到端测试会起一次性的 DSH 实例。**清理时只准杀自己 spawn 出来的那个 PID**：

- ✅ `server.kill('SIGTERM')`／`kill <自己记下的 pid>`
- ❌ `pkill -f "dsh web"`／`lsof -iTCP -sTCP:LISTEN | grep node | xargs kill`

后者会连**用户正在用的 DSH**（3080 端口）和其他项目的服务一起杀掉。这个错误在开发过程中真实发生过一次，所以写在这里当作硬性约束：**任何按进程名或按端口范围匹配的批量 kill，都不允许出现在本项目的调试、测试和清理流程里。** 仓库里的测试代码本来就遵守这条（只 kill 自己的 child process），危险的是在 shell 里图省事的那几条命令。

## 测试

```bash
npm test                              # 两个 Node 套件
npm run test:browser                  # 真浏览器，需要 Playwright + React
npm run test:e2e                      # 真 DSH + 真浏览器，需要 dsh + Playwright
node repro-settings.mjs               # 见下
```

`test/structure.test.mjs` 拿 stub `react` / `react-dom` **直接跑整个 bundle**：`apply(ctx)` → slot 注册 → 渲染 → 点击 → 再渲染，然后遍历元素树断言。它执行的是**真正发布的代码**，不是副本。

覆盖 `node --check` 看不见的东西：注册契约（只占两个 composer 行、不碰 chain、命名空间是硬依赖）、dev gate 的显隐、两个面板能渲染出可点的触发器、备忘录那个面**非受控**（children 为空、`ContentEditable` 为 `'true'`）、一次按键写进 store 的是 **markdown 源码**（不是 `<p>…</p>`，也不是别的项目的路径），以及**旧宿主被识别出来并禁止编辑**。

`test/markdown.test.mjs` 测 markdown 内核本身，重点是**往返**：源码 → 编辑面 → 源码。它自带一个会**真正解析 HTML** 的迷你 DOM（解实体、`tagName` 大写、能读回属性），因为序列化那半边读的是节点而不是字符串——只断言 HTML 串等于什么，等于什么都没证明。

这个文件同时钉住那些**只打错一个字符就会静默改稿**的地方：多行列表项、行内代码里的 markdown、`&`/`<` 这类字符的转义往返、原始 HTML 与 `javascript:` 不会变成活的、以及输入规则（`- ` 变成列表时前缀必须被吃掉、已经结构化的块绝不重写、没有选区时不动手）。

> **假 DOM 必须比浏览器更难用，不能更方便。** 这里踩过两次：
>
> - 迷你 DOM 的 `children` 原本返回真数组，于是 `children.some(...)` 全绿通过；浏览器里 `children` 是 HTMLCollection，**没有** Array 方法，于是「含列表的备忘录」每敲一个键就抛异常——不保存、不显示状态、重开回到原样。现在假 DOM 返回的集合**只有下标和 `length`**，同一个错误会在 Node 里直接炸。
> - 浏览器**不会把光标放进空块元素**。`# ` 之后打标题，字落在标题**外面**，`Title<h1></h1>`。这在任何假 DOM 里都测不出来，只有真浏览器会这样。

`test/browser/run.mjs` 就是为此存在的：它把**真实的 bundle** 挂到**真实的 React 19** 上，在 Chromium 里用键盘打字，然后断言屏幕上是什么、插件请求存了什么。`---` 和 `# ` 都是它抓出来的（前者是漏了规则，后者是光标放错）。它自带 `test/browser/index.html`（一个只挂备忘录的壳子）和用本机 React 现拼的 `vendor.js`；找不到 Playwright / React 时会打印跳过原因并退出 0，所以不会拖累 `npm test`。

`test/e2e/run.mjs` 是**唯一能回答「这个插件在真产品里到底生效了吗」的套件**，因为前面三个都自己挂载组件，回答不了三件事：插件的 `turn-error` 条目到底**覆盖**了产品那行还是被产品那行挡住？槽位真的按契约传了 `node.data` / `sessionId` / `useChat` / `useSession` 吗？点一下**真的**能让会话继续吗？

它的做法是**起一个一次性的 DSH**：自己的 `DSH_HOME`、自己的端口、真的 web app，配一个**永远返回那条 400 的假提供方**；然后用 Chromium 打开发下来的带 token 的 URL，真的敲字、真的等失败、真的点按钮，最后断言「产品那行被替换了」「按钮在消息右侧且同一行」「请求数变多、出现了新的一轮、记录里有『继续』」。你那台机器上的实例全程不在画面里，临时 home 跑完即删（`KEEP_E2E_HOME=1` 可保留现场）。整套要跑两三分钟——它真的在冷启动一个 DSH。

失败重试的注册还额外被 `test/structure.test.mjs` 用一个**模拟真规则的 register 桩**钉着：桩里有一个产品占位的 `turn-error`（priority 0），并实现了「同 priority 二次注册就抛」。所以 `priority: -1` 是被测试保证的，而不是靠注释；把它改回 0，套件会立刻报出和真实启动一样的异常，同时证明另外两个工具仍然活着（`apply` 里那层 try/catch 就是干这个的）。

输入规则和序列化都在同一个闭包里，bundle 又是一个预打包文件、没有自己的模块通道，所以 `module.exports` 上挂了一个 `internals`（`markdownToHtml` / `nodesToMarkdown` / `applyInputRules` / `isEmptySurface` / `TurnErrorRow`）给测试用；cordis 只读它认识的键。

`repro-settings.mjs` 是诊断工具，不是测试：它**在 Node 里挂载部署中那个真实的 settings 服务**，配一个 mock 的 `configEditor`，然后调用浏览器会调的那两个方法（`update` 写提示词、`mutate` 写某个项目的备忘录）。读写契约出问题时（比如 volatile 规则、path op 语义、字段顺序），它能不启浏览器就把原因定死——上次就是靠它把「旧宿主」这个结论钉下来的。

## 交互

**快捷提示词**（`conversation.input.left`）：点一行把提示词写进输入框；行尾四个按钮分别是插入、复制、编辑、删除。删除需要二次确认。输入框里已有内容时，插入会追加而不是覆盖。

**备忘录**（`conversation.input.right`）：**一个既在编辑又在渲染的 markdown 面**——不是 textarea 加一个预览视图，所以没有模式可切。输入停止 900ms 后自动保存，失焦和关闭面板时立刻落盘。右上角显示当前项目名，底部显示字数——保存是自动的，所以没有保存按钮。清空需要二次确认。

- 存的是 **markdown 源码**，看的是 **渲染结果**：`markdownToHtml` 把源码铺进编辑面，`nodesToMarkdown` 把编辑面写回源码，两者覆盖同一个子集（块：段落、`#`…`######`、围栏代码、引用、无序/有序列表、分隔线；行内：`**粗**`、`*斜*`、`` `码` ``、`~~删~~`、链接、图片、硬换行）。子集外的东西**原样留成文本**，不会被重新解释；原始 HTML 一律转义，`javascript:` / `data:` 永远不会变成活的链接。
- 边打边成型：`# `、`- `、`1. `、`> `、`---`/`***`/`___` 这类前缀在**敲下的瞬间**变成对应结构（`applyInputRules`）。**空备忘录的第一行也算数**——浏览器会把那行留成一个裸文本节点而不是段落，`caretBlock` 认它，否则「新开的备忘录里打 `- `」这条最常用的路径会静默失灵。
- **围栏不一样：它由换行触发。** ` ```js ` 的信息串在打完之前是不可知的——在第三个反引号就转换，`js` 会变成代码**内容**（`<code>js</code>`）；在 `j` 上转换，`s` 又留在外面。所以这条规则跑在**换行**那一刻，转换的是光标刚刚离开的那一行（`closeFenceLine`）。守卫是「光标所在的块必须是空的」：那才区分得开「刚在围栏行按了回车」和「在旧围栏行下面的段落里打字」。
- 几条容易踩的规则细节：分隔线的 pattern **两端都锚定**（只有整块就是一条分隔线时才触发，段落里的一行不算），并且**排在列表规则前面**，否则 `- - -` 会被当成一个文本为 `- -` 的列表项；分隔线是**空元素**，没有地方放光标，所以规则会在它后面补一个空段落（`tail`），否则下一笔会打在你自己刚画的那条线**上面**。
- **空块必须自带一个占位 `<br>`**：浏览器不会把光标放进空的块元素，没有它，`# ` 之后打的标题会落在标题**外面**（`Title<h1></h1>`）。序列化时 `tidy` 会把首尾空白连同这个占位一起剪掉，所以源码里看不到它。清空编辑面时也只清「真正什么都没有」的（`p`/`div`/`br`）——空的 `h1`、`ul`、`blockquote` 是作者刚打开的块，清掉它等于删掉他的工作。
- 底部的状态：没动过的、已存好的备忘录显示 `已保存`，动过显示 `未保存`，落盘后回到 `已保存`。内容被删空时会**删掉存储里的条目**（而不是存一个换行），状态也不会卡在 `未保存`。
- 规则在**粘贴时也跑**：不跑的话编辑面显示的东西会和源码的意思不符（粘进来的 `- a` 停在屏幕上当文本，而备忘录本身是 markdown，重开就变成列表）。规则产出的东西，正是这段源码本来就会解析成的样子。**输入法组合期间不跑**：组合中的数据归输入法所有，在它提交前替换掉那个节点会把组合一并弄丢。
- 打开面板会把光标放到**末尾**（`focus()` + `caretToEnd()`）：备忘录是拿来接着写的，不是拿来从头读的。
- 这个面是**非受控**的：React 从不渲染它的 children，只在需要时由 effect 写 `innerHTML`。因为受控重渲染会把光标弹回开头——所以「自己打字的回声」会被识别出来并跳过，改 DOM 只在外部真的换了内容时发生（`emittedRef`）。
- 序列化会**丢掉纯空白的块**：删光正文后浏览器常留下一个空的 `<div><br></div>`，它会序列化成 `"\n"`。留着它，备忘录就永远不算空——提示不回来、存储里的条目也删不掉。
- 只做**一个子集**是有意的：所见即所存这条保证只在两边都认的语法上成立。表格、任务列表之类会以源码形式显示，而不是渲染成表格。
- **原生撤销不可靠**：输入规则和「清空」是直接改 DOM 的，浏览器自己的 undo 栈不一定跟得上——`⌘Z` 可能撤掉了文字却留下结构。要精确回退就把那一段删掉重打。这是所见即所得编辑面的固有取舍，不是这里独有的 bug。
- 早先那版「预览 / 编辑」开关、以及对 `@deepseek-ai/dsh-client-ui-primitives` 里 `MarkdownText` 的依赖都已经去掉：备忘录现在自带渲染，这个包只 `require` `react` 和 `react-dom`（测试里断言了这一点）。

## 失败重试

「本轮运行失败」那一行的右侧会多一个 **重试** 按钮：点它等于在输入框里发一条「继续」，但不用你打字。提供方抽风（上游 5xx、网关 400、连接断掉）导致的失败，点一下就能接着跑。

- **它是替换，不是插入。** `conversation.chat.node` 是 **keyed** 槽，一种节点只有一个渲染者；产品文档写明「registering an already-occupied key replaces that occupant」。所以这一行是**本包重新实现的**：红点、`本轮运行失败`/`任务已停止` 标题、原始错误文本、错误码，都按产品的样子重画（`docs/retry-row.png` 就是真实截图），右侧多出来的才是按钮。
- **`priority: -1` 是承重的，不是装饰。** keyed 单元按 priority **升序**取最低的那个渲染，而在**相同 priority** 上二次注册会**抛异常**。用 0 会在启动时抛，把这个包的另外两个工具一起带下去；-1 才能覆盖产品那一行，同时把产品那行原封不动地留作回落。
- **崩溃会自己退位。** 同一个机制本身就是安全网：条目渲染时抛错会被「abdicate」，槽位转去渲染产品自己那一行——所以这里最坏的结果是「和以前一样」。
- **什么时候不出现**：不是最后一个失败轮次（免得点十轮之前的报错却从当下接着跑）、当前有轮次在跑（发了也是排队）、以及 `AUTH` / `ACCOUNT_SIGN_IN_REQUIRED` / `ACCOUNT_SIGNED_OUT` 这类「再点也一定同样失败」的错误。
- **点下去发生什么**：`sessions.binding(sessionId).session.prompt([{type:'text',text:'继续'}], 'queue')`——就是 composer 自己发送时调的那个 `ISession.prompt`。会话句柄在**点击时**才解析，所以重连、重开之后不会往一个死句柄里发。发送期间按钮变成「重试中…」并禁用；被宿主拒绝时原因写在行内，不会看起来像没反应。
## 只在 dev 模式显示

两个入口都包在 `devOnly()` 里，只有会话当前跑在 `dev` preset 时才渲染。判定读的是
`sessions.byId[id].projectionValues.agentPreset`——**和产品自己的模式芯片读的是同一个字段**，
所以标题栏显示的模式和这两个入口的显隐不可能不一致。

这是**渲染期分支，不是注册期决策**：条目对所有会话都注册，会话切进/切出 `dev` 时当场增减，
不需要重新注册、也不需要刷新。

宿主那行 `dev-tools`（存储命名空间的所有者）**故意留在全局组合里**——gate 管的是 UI，不是数据。
把它塞进 preset 会让客户端插件的 `inject: ['remote.settings', ...]` 在非 dev 会话里永远等不到命名空间。

> 注意：新会话的默认模式由 `agent-preset-registry` 的 `selectedDefault` 决定，当前是 `cordis`（创造模式），
> 不是 `dev`。要把新会话直接开成 dev，改 profile patch：
>
> ```yaml
> - id: agent-preset-registry
>   config:
>     selectedDefault: dev
> ```

## 安装

```bash
dsh plugin --profile web add 'github:xiehuacheng/dsh-plugins#path:/packages/dsh-dev-tools'
```

然后重启 DSH。模式选择器里会出现 `dev`。

## 依赖

`@deepseek-ai/schemastery` 固定为 `3.18.4`，与运行时 settings 服务用的是同一版本——`.volatile()` 是 3.18.4 才有的 API。
