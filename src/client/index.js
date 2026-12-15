// DSH Web client contribution for @orange/dsh-dev-tools.
//
// The browser half is shipped pre-wrapped: this deployment has no build step
// for profile plugins, so the `window.__ModuleLoader__` envelope below IS the
// module boundary (the same shape tsdown would emit), and every side effect —
// including the stylesheet — lives inside the factory closure so it runs at
// materialization rather than at script execution.
//
// Two entries land in the composer tool row, inside the input card:
//
//   conversation.input.left   → 快捷提示词
//   conversation.input.right  → 备忘录
//
// Both read and write the `dev-tools` settings namespace declared by this
// package's host half. That wire is backed by the active profile's patch, so
// the data lives in `cordis.patch.yml` and survives restarts.
//
// Storage shape differs per tool, deliberately: the prompt library is one flat
// list, while memos are keyed by PROJECT — the current session's working
// directory — so every session open on the same directory shares one note.

var module = { exports: {} };
var exports = module.exports;

window.__ModuleLoader__.load({
  id: "@orange/dsh-dev-tools",
  factory: (require) => {

    const React = require("react");
    // Needed for one thing only: `createPortal`. The composer seat is
    // `position: sticky` with a z-index, which makes it a stacking context —
    // a panel rendered inside it can never paint above the frame's own
    // floating controls (the jump-to-bottom button) no matter what z-index it
    // declares. Portal to `document.body` and the panel sits on the frame's
    // real overlay layer, exactly like the shipped menus.
    const ReactDOM = require("react-dom");

    /** Settings namespace = the profile entry id of this package's host row. */
    const NS = 'dev-tools'

    const CSS = [
      // ── the two composer buttons ──────────────────────────────────────────
      // These mirror the shipped composer chrome exactly (the model select and
      // permission chip): TRANSPARENT fill, no border, label-secondary text,
      // and `interactive-bg-hover` as the only fill. A filled `bg-layer-*`
      // button is wrong here — in the light theme every `bg-layer-*` token is
      // pure #fff, so a filled button on the white composer card is invisible
      // apart from its hairline border.
      '.devt-btn{border-radius:var(--dsw-radius-sm);height:28px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;outline:none;align-items:center;gap:4px;padding:0 8px;font-size:13px;font-family:inherit;line-height:20px;display:inline-flex;cursor:pointer;white-space:nowrap}',
      '.devt-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.devt-btn:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.devt-btn.open{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.devt-btn:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}',
      '.devt-btn svg{display:block;flex:none}',
      '.devt-dot{position:relative}',
      '.devt-dot::after{content:"";position:absolute;top:3px;right:3px;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-brand-primary)}',

      // ── the anchored panel ────────────────────────────────────────────────
      // Wears the frame's own floating-surface recipe (`specific-menu` fill,
      // menu backdrop blur, `elevation-prominent` shadow) rather than an
      // invented one, so it matches every other popover in the product in both
      // themes. `z-index: 1100` is the layer the shipped floating panels use;
      // the panel is portaled to `document.body` so that number actually
      // applies (see the ReactDOM import).
      '.devt-panel{position:fixed;z-index:1100;box-sizing:border-box;display:flex;flex-direction:column;max-height:min(60vh,460px);border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);border:0;overflow:hidden;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}',
      '.devt-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.devt-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.devt-sub{color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.devt-body{overflow:auto;padding:6px}',
      '.devt-foot{display:flex;align-items:center;gap:8px;justify-content:space-between;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1)}',

      // ── rows ──────────────────────────────────────────────────────────────
      '.devt-row{display:flex;align-items:flex-start;gap:8px;padding:8px;border-radius:var(--dsw-radius-sm)}',
      '.devt-row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.devt-rowmain{flex:1;min-width:0;cursor:pointer}',
      '.devt-rowtitle{font-weight:600;font-size:13px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.devt-rowbody{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.devt-rowacts{display:flex;gap:2px;flex:none;opacity:.7}',
      '.devt-row:hover .devt-rowacts{opacity:1}',

      // ── controls ──────────────────────────────────────────────────────────
      '.devt-ibtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border:none;border-radius:var(--dsw-radius-sm);background:0 0;color:var(--dsw-alias-label-secondary);cursor:pointer;font-family:inherit}',
      '.devt-ibtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.devt-ibtn:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.devt-ibtn.danger:hover{color:var(--dsw-alias-state-error-primary)}',
      '.devt-ibtn.ok{color:var(--dsw-alias-state-success-primary)}',
      // Secondary fill is the translucent hover tint, so it reads as a surface
      // in BOTH themes instead of a white patch in the light one.
      '.devt-btn2{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 12px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-size:12.5px;font-family:inherit;cursor:pointer}',
      '.devt-btn2:hover{border-color:var(--dsw-alias-brand-primary)}',
      '.devt-btn2:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      // The primary pair inverts per theme (`button-primary-fill` is near-black
      // in light and near-white in dark), so its label must invert with it;
      // a literal `#fff` is unreadable on the dark theme's near-white fill.
      '.devt-btn2.primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted);border-color:transparent}',
      '.devt-btn2.primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:transparent}',
      '.devt-btn2.danger{color:var(--dsw-alias-state-error-primary)}',
      '.devt-btn2[disabled]{background:0 0;color:var(--dsw-alias-label-dimmed);border-color:var(--dsw-alias-border-l1);cursor:not-allowed}',
      '.devt-field{display:flex;flex-direction:column;gap:6px;padding:8px}',
      '.devt-input,.devt-area{width:100%;box-sizing:border-box;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);padding:7px 9px;font-size:12.5px;font-family:inherit;outline:none;resize:vertical}',
      '.devt-input:focus,.devt-area:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.devt-input::placeholder,.devt-area::placeholder{color:var(--dsw-alias-label-caption)}',
      '.devt-area{min-height:180px;line-height:1.6}',
      // ── the memo's markdown surface ───────────────────────────────────────
      // ONE editable surface, not a textarea plus a rendered view: the editor
      // holds the rendered markup while the draft is stored as markdown source,
      // so the author never switches modes. Most of the chrome below is only
      // what the browser does not supply for CONTENTEDITABLE — the block and
      // inline styling for the tags this file's own renderer emits.
      '.devt-editor{min-height:180px;max-height:min(60vh,460px);overflow:auto;box-sizing:border-box;width:100%;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);padding:8px 10px;font-size:13px;line-height:1.65;font-family:inherit;outline:none;overflow-wrap:anywhere;cursor:text}',
      '.devt-editor:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.devt-editor[contenteditable=false]{cursor:not-allowed;opacity:.6}',
      // Only a genuinely empty surface shows the hint, so it never overlays
      // real content.
      '.devt-editor:empty::before{content:attr(data-placeholder);color:var(--dsw-alias-label-caption);pointer-events:none}',
      // The emitted block set: this box owns the margins, because nothing else
      // in the frame styles markup the author types here.
      '.devt-editor>*:first-child{margin-top:0}',
      '.devt-editor>*:last-child{margin-bottom:0}',
      '.devt-editor p,.devt-editor blockquote,.devt-editor pre,.devt-editor ul,.devt-editor ol{margin:0 0 8px}',
      '.devt-editor h1,.devt-editor h2,.devt-editor h3,.devt-editor h4,.devt-editor h5,.devt-editor h6{margin:12px 0 6px;line-height:1.35;font-weight:600}',
      '.devt-editor h1{font-size:19px}',
      '.devt-editor h2{font-size:17px}',
      '.devt-editor h3{font-size:15.5px}',
      '.devt-editor h4,.devt-editor h5,.devt-editor h6{font-size:14px}',
      '.devt-editor ul,.devt-editor ol{padding-left:22px}',
      '.devt-editor li{margin:2px 0}',
      '.devt-editor blockquote{padding:2px 0 2px 10px;border-left:3px solid var(--dsw-alias-border-l3);color:var(--dsw-alias-label-secondary)}',
      '.devt-editor pre{padding:8px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);overflow-x:auto;white-space:pre-wrap}',
      '.devt-editor code{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12.5px}',
      '.devt-editor :not(pre)>code{padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-layer-1)}',
      '.devt-editor hr{margin:12px 0;border:0;border-top:1px solid var(--dsw-alias-border-l2)}',
      '.devt-editor a{color:var(--dsw-alias-brand-primary);text-decoration:underline}',
      '.devt-editor img{max-width:100%;border-radius:var(--dsw-radius-sm)}',
      '.devt-editor del{color:var(--dsw-alias-label-secondary)}',
      '.devt-label{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.devt-note{padding:6px 12px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}',
      '.devt-note.err{color:var(--dsw-alias-state-error-primary)}',
      '.devt-note.dim{color:var(--dsw-alias-label-secondary)}',
      '.devt-empty{padding:22px 12px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.7}',

      // ── the failed-turn row ───────────────────────────────────────────────
      // The shipped row's own grid (dot / copy / trailing), so a replaced row
      // still lines up with the rest of the transcript. The tokens are the
      // product's: this box sits inside the chat, not inside the panel.
      '.devt-errrow{display:grid;grid-template-columns:10px minmax(0,1fr) auto;align-items:start;gap:8px;padding:2px 0;font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px))}',
      '.devt-errdot{width:6px;height:6px;margin-top:7px;border-radius:50%;background:var(--dsw-alias-state-error-primary)}',
      '.devt-errcopy{min-width:0;overflow-wrap:anywhere}',
      '.devt-errtitle{color:var(--dsw-alias-state-error-primary);margin-right:6px;font-weight:600}',
      '.devt-errmsg{color:var(--dsw-alias-label-secondary)}',
      '.devt-errcode{color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-markdown-code-block-small)}',
      '.devt-errtail{display:flex;align-items:center;gap:8px;min-width:0}',
      // A quiet, compact button: it sits on the transcript's own line, so it is
      // text-height rather than the panel's 28px chrome.
      '.devt-retry{flex:none;height:20px;padding:0 8px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:inherit;line-height:1;cursor:pointer;white-space:nowrap}',
      '.devt-retry:hover:enabled{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.devt-retry:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}',
      '.devt-retry:disabled{opacity:.55;cursor:default}',
      '.devt-errfail{margin-top:2px;color:var(--dsw-alias-state-error-primary);font-size:12px}',

      // ── narrow screens (phone) ────────────────────────────────────────────
      // Below 768px the composer tool row has no width for two text labels: the
      // shipped toolbar wraps into a second row and eats ~40px of transcript
      // height. Keep the icons; the label node stays in the accessibility tree
      // (visually hidden) so the buttons keep their names.
      '@media (max-width:768px){.devt-btn{padding:0 6px}.devt-btn>span{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}}',


    ].join('')

    const TEXT = {
      promptsTitle: '快捷提示词',
      memoTitle: '备忘录',
      insert: '插入到输入框',
      copy: '复制',
      copied: '已复制到剪贴板',
      copyFail: '复制失败：浏览器拒绝了剪贴板访问',
      edit: '编辑',
      del: '删除',
      add: '新增提示词',
      save: '保存',
      cancel: '取消',
      saved: '已保存',
      saving: '保存中…',
      dirty: '未保存',
      clear: '清空',
      clearConfirm: '确认清空',
      titleField: '标题',
      bodyField: '内容',
      titlePlaceholder: '例如：代码审查',
      bodyPlaceholder: '提示词全文…',
      emptyPrompts: '还没有提示词。',
      emptyPromptsHint: '点下面的「新增提示词」记下第一条。',
      emptyMemo: '在这里随便写点什么，支持 Markdown。停止输入后自动保存。',
      staleHost: '宿主插件仍是旧版本，无法保存备忘录：运行中的进程里没有 memos 字段。'
        + '宿主半边只在 DSH 启动时加载，HMR 只重载浏览器这一半——重启 DSH 即可生效（快捷提示词不受影响）。',
      confirmYes: '删除',
      confirmNo: '取消',
      unavailable: '设置通道不可用',
      // Failed-turn row. The first five mirror the shipped chat strings, because
      // this row REPLACES the shipped one and must not read differently.
      turnError: '本轮运行失败',
      taskStopped: '任务已停止',
      failureSignedOut: '任务已因退出 DeepSeek 登录而停止。',
      failureInterrupted: 'DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），'
        + '重新启动后本轮已中止。未完成的工具调用结果未知。',
      failureSignInRequired: '请先登录 DeepSeek，并确认请求地址支持账号认证。',
      failureQuota: '当前请求的额度已用尽',
      failureAuth: 'API 密钥无效',
      retry: '重试',
      retrying: '重试中…',
      retryTitle: '继续这一轮（等同于在输入框里发送「继续」）',
      retryFailed: '重试失败',
      retryUnavailable: '当前会话不可用，无法重试',
      confirmYes: '删除',
      confirmNo: '取消',
      unavailable: '设置通道不可用',
      // Failed-turn row. The first five mirror the shipped chat strings, because
      // this row REPLACES the shipped one and must not read differently.
      turnError: '本轮运行失败',
      taskStopped: '任务已停止',
      failureSignedOut: '任务已因退出 DeepSeek 登录而停止。',
      failureInterrupted: 'DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），'
        + '重新启动后本轮已中止。未完成的工具调用结果未知。',
      failureSignInRequired: '请先登录 DeepSeek，并确认请求地址支持账号认证。',
      failureQuota: '当前请求的额度已用尽',
      failureAuth: 'API 密钥无效',
      retry: '重试',
      retrying: '重试中…',
      retryTitle: '继续这一轮（等同于在输入框里发送「继续」）',
      retryFailed: '重试失败',
      retryUnavailable: '当前会话不可用，无法重试',
      confirmYes: '删除',
      confirmNo: '取消',
      unavailable: '设置通道不可用',
      // Failed-turn row. The first five mirror the shipped chat strings, because
      // this row REPLACES the shipped one and must not read differently.
      turnError: '本轮运行失败',
      taskStopped: '任务已停止',
      failureSignedOut: '任务已因退出 DeepSeek 登录而停止。',
      failureInterrupted: 'DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），'
        + '重新启动后本轮已中止。未完成的工具调用结果未知。',
      failureSignInRequired: '请先登录 DeepSeek，并确认请求地址支持账号认证。',
      failureQuota: '当前请求的额度已用尽',
      failureAuth: 'API 密钥无效',
      retry: '重试',
      retrying: '重试中…',
      retryTitle: '继续这一轮（等同于在输入框里发送「继续」）',
      retryFailed: '重试失败',
      retryUnavailable: '当前会话不可用，无法重试',
      confirmYes: '删除',
      confirmNo: '取消',
      unavailable: '设置通道不可用',
      // Failed-turn row. The first five mirror the shipped chat strings, because
      // this row REPLACES the shipped one and must not read differently.
      turnError: '本轮运行失败',
      taskStopped: '任务已停止',
      failureSignedOut: '任务已因退出 DeepSeek 登录而停止。',
      failureInterrupted: 'DSH 进程在本轮完成前退出（例如被强制结束、崩溃或关闭超时），'
        + '重新启动后本轮已中止。未完成的工具调用结果未知。',
      failureSignInRequired: '请先登录 DeepSeek，并确认请求地址支持账号认证。',
      failureQuota: '当前请求的额度已用尽',
      failureAuth: 'API 密钥无效',
      retry: '重试',
      retrying: '重试中…',
      retryTitle: '继续这一轮（等同于在输入框里发送「继续」）',
      retryFailed: '重试失败',
      retryUnavailable: '当前会话不可用，无法重试',
      needTitle: '请填写标题',
      needBody: '请填写内容',
      writeNeedSession: '当前会话尚未就绪，无法写入输入框',
      project: '项目',
    }

    // ── icons ───────────────────────────────────────────────────────────────
    // Inline SVG keeps the row free of an icon dependency; 14px matches the
    // shipped composer chrome.
    const svg = (children, size) => React.createElement(
      'svg',
      {
        width: size || 14, height: size || 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
      },
      children,
    )
    const IconPrompts = () => svg([React.createElement('path', { key: 'a', d: 'M3 3.5h10M3 7h10M3 10.5h6' })])
    const IconMemo = () => svg([React.createElement('path', { key: 'a', d: 'M4 2.5h8v11l-4-2.6-4 2.6z' })])
    const IconInsert = () => svg([
      React.createElement('path', { key: 'a', d: 'M8 2.5v6.5M5.2 6.2L8 9l2.8-2.8M3 12.5h10' }),
    ], 12)
    const IconCopy = () => svg([
      React.createElement('rect', { key: 'a', x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.5 }),
      React.createElement('path', { key: 'b', d: 'M10.5 5.5v-1a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4.5v5A1.5 1.5 0 0 0 4 11h1' }),
    ], 12)
    const IconEdit = () => svg([React.createElement('path', { key: 'a', d: 'M11.2 2.9l1.9 1.9-8 8-2.4.5.5-2.4z' })], 12)
    const IconTrash = () => svg([React.createElement('path', { key: 'a', d: 'M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.2h4.8l.6-8.2' })], 12)
    const IconPlus = () => svg([React.createElement('path', { key: 'a', d: 'M8 3.5v9M3.5 8h9' })], 12)
    const IconCheck = () => svg([React.createElement('path', { key: 'a', d: 'M3.5 8.5l3 3 6-7' })], 12)
    // #region markdown-core
    // ── markdown core ───────────────────────────────────────────────────────
    //
    // A deliberately SMALL markdown subset, in both directions, because both
    // halves must agree or the draft silently changes under the author:
    //
    //   blocks  paragraph, #..###### heading, fenced code, blockquote,
    //           - / * / + list, 1. / 1) list, thematic break
    //   inline  **bold**, *italic*, `code`, ~~strike~~, [text](url),
    //           ![alt](src), hard line break
    //
    // Anything outside the subset survives as escaped literal TEXT rather than
    // being reinterpreted, so an unsupported construct is never silently
    // rewritten. Raw HTML is escaped, matching the product's own markdown
    // policy (`MarkdownText` disables it too).
    //
    // The serializer reads the DOM, so the test harness supplies a minimal DOM
    // rather than this file growing a parser it cannot exercise.

    /** Escape the five characters that could open markup or break an attribute. */
    function esc(text) {
      return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
    }

    /** Only these schemes may become a live link or image source. */
    function safeUrl(url) {
      const value = String(url).trim()
      if (value === '') return false
      if (/^(https?:|mailto:|#|\/|\.)/i.test(value)) return true
      return false
    }

    /** Inline markdown → HTML. Code spans are stashed first so no later rule rewrites them. */
    function inlineToHtml(text) {
      const codes = []
      let out = esc(text).replace(/`([^`]+)`/g, (_match, code) => {
        codes.push(code)
        return '\u0000' + (codes.length - 1) + '\u0000'
      })
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, src) => (
        safeUrl(src) ? '<img alt="' + alt + '" src="' + src + '">' : match
      ))
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, href) => (
        safeUrl(href) ? '<a href="' + href + '">' + label + '</a>' : match
      ))
      out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>')
      out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>')
      out = out.replace(/(^|[^\w_])_([^_]+)_(?![\w_])/g, '$1<em>$2</em>')
      out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>')
      return out.replace(/\u0000(\d+)\u0000/g, (_match, index) => '<code>' + codes[Number(index)] + '</code>')
    }

    /** Whether a line opens a block, i.e. ends the paragraph above it. */
    function opensBlock(line) {
      return /^\s*(#{1,6}\s|```|~~~|>|[-*+]\s|\d+[.)]\s)/.test(line)
        || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)
    }

    /**
     * Read one list's items from `start`, absorbing their indented
     * continuation lines.
     *
     * The serializer writes a multi-line item body as `- first` followed by
     * two-space indented lines, so a parser that stopped at the first unmarked
     * line would split one item into a list plus a stray paragraph — a
     * Shift+Enter inside a list item would silently restructure the draft.
     * @returns the items' HTML and the index after the last line consumed.
     */
    function readListItems(lines, start, marker) {
      const items = []
      let index = start
      let current = null
      while (index < lines.length) {
        const match = marker.exec(lines[index])
        if (match !== null) {
          if (current !== null) items.push(current)
          current = [match[1]]
          index += 1
          continue
        }
        if (current !== null && /^(\s{2,}|\t)/.test(lines[index]) && !opensBlock(lines[index])) {
          current.push(lines[index].replace(/^(\s{2,}|\t)/, ''))
          index += 1
          continue
        }
        break
      }
      if (current !== null) items.push(current)
      return {
        html: items
          .map((parts) => '<li>' + parts.map((part) => inlineToHtml(part)).join('<br>') + '</li>')
          .join(''),
        next: index,
      }
    }

    /**
     * Markdown → HTML for the editing surface.
     * @param markdown - draft source.
     * @returns HTML with one element per block; never raw author HTML.
     */
    function markdownToHtml(markdown) {
      const lines = String(markdown === undefined || markdown === null ? '' : markdown)
        .replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      let i = 0
      while (i < lines.length) {
        const line = lines[i]

        const fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line)
        if (fence !== null) {
          const marker = fence[1]
          const body = []
          i += 1
          while (i < lines.length && lines[i].trim().slice(0, marker.length) !== marker) {
            body.push(lines[i])
            i += 1
          }
          i += 1
          const lang = fence[2] === '' ? '' : ' data-lang="' + esc(fence[2]) + '"'
          blocks.push('<pre' + lang + '><code>' + esc(body.join('\n')) + '</code></pre>')
          continue
        }

        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading !== null) {
          const level = heading[1].length
          blocks.push('<h' + level + '>' + inlineToHtml(heading[2]) + '</h' + level + '>')
          i += 1
          continue
        }

        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
          blocks.push('<hr>')
          i += 1
          continue
        }

        if (/^\s*>\s?/.test(line)) {
          const body = []
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
            body.push(lines[i].replace(/^\s*>\s?/, ''))
            i += 1
          }
          blocks.push('<blockquote>' + markdownToHtml(body.join('\n')) + '</blockquote>')
          continue
        }

        // One list consumes its items AND their indented continuation lines.
        // The serializer writes a multi-line item body as `- first` + two-space
        // indented lines, so a parser that stopped at the first unmarked line
        // would split one item into a list plus a stray paragraph — a Shift+Enter
        // inside a list item would silently restructure the draft.
        const bullet = /^\s*[-*+]\s+(.*)$/
        if (bullet.test(line)) {
          const list = readListItems(lines, i, bullet)
          blocks.push('<ul>' + list.html + '</ul>')
          i = list.next
          continue
        }

        const numbered = /^\s*\d+[.)]\s+(.*)$/
        if (numbered.test(line)) {
          const list = readListItems(lines, i, numbered)
          blocks.push('<ol>' + list.html + '</ol>')
          i = list.next
          continue
        }

        if (/^\s*$/.test(line)) {
          i += 1
          continue
        }

        const paragraph = [line]
        i += 1
        while (i < lines.length && !/^\s*$/.test(lines[i]) && !opensBlock(lines[i])) {
          paragraph.push(lines[i])
          i += 1
        }
        const joined = paragraph.reduce((acc, part) => (
          acc === '' ? inlineToHtml(part) : acc + '<br>' + inlineToHtml(part)
        ), '')
        blocks.push('<p>' + joined + '</p>')
      }
      return blocks.join('')
    }

    /**
     * Collapse runs of horizontal whitespace the way the block-level
     * serializer wants them, and trim the ends.
     *
     * Newlines INSIDE the text are deliberately left alone: this editor maps a
     * line break to `<br>` and `<br>` back to a newline, so collapsing them here
     * would silently join two lines the author typed. At the ENDS they go: a
     * block's trailing `<br>` is either a caret placeholder this file inserted
     * or a break the author cannot see, and neither belongs in the source.
     *
     * `\u00a0` is what a browser inserts for a space in some editing paths, so it
     * folds to a plain space rather than surviving into the draft as a
     * non-breaking space.
     */
    function tidy(text) {
      return String(text)
        .replace(/\u00a0/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .replace(/^\s+|\s+$/g, '')
    }

    /** Tags that make a list item a block container rather than inline text. */
    const BLOCK_TAGS = new Set(['p', 'div', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

    /**
     * A node's child ELEMENTS as a plain array.
     *
     * `children` is an HTMLCollection in a browser: indexable and `length`-ed,
     * with NONE of Array's methods. `Array.from` is what makes it safe to ask
     * questions of it — calling `children.some(...)` directly threw on every
     * keystroke inside a list item, which is why a memo holding a list stopped
     * saving at all.
     */
    function childElements(node) {
      const list = node.children
      return (list === undefined || list === null) ? [] : Array.from(list)
    }

    /**
     * One list item's source.
     *
     * An item whose children are inline is serialized as INLINE, not as a block
     * container: `<li>a<br>b</li>` is one item with a line break, and running it
     * through the block serializer would turn that break into a blank line —
     * `a\n\nb` — which the parser then reads back as text plus a stray
     * paragraph, restructuring the draft on a Shift+Enter.
     */
    function listItemSource(item) {
      const blocky = childElements(item).some((child) => BLOCK_TAGS.has(String(child.tagName).toLowerCase()))
      return blocky ? nodesToMarkdown(item) : tidy(inlineToMarkdown(item))
    }

    /** One element's inline children → markdown. */
    function inlineToMarkdown(node) {
      let out = ''
      const children = node.childNodes === undefined ? [] : node.childNodes
      for (let index = 0; index < children.length; index += 1) {
        const child = children[index]
        if (child.nodeType === 3) {
          out += String(child.textContent).replace(/[ \t\r\n]+/g, ' ')
          continue
        }
        if (child.nodeType !== 1) continue
        const tag = String(child.tagName).toLowerCase()
        const inner = inlineToMarkdown(child)
        const bare = inner.replace(/^ | $/g, '')
        if (tag === 'br') out += '\n'
        else if (tag === 'strong' || tag === 'b') out += bare === '' ? inner : '**' + bare + '**'
        else if (tag === 'em' || tag === 'i') out += bare === '' ? inner : '*' + bare + '*'
        else if (tag === 'del' || tag === 's' || tag === 'strike') out += bare === '' ? inner : '~~' + bare + '~~'
        else if (tag === 'code') out += '`' + inner + '`'
        else if (tag === 'a') out += '[' + bare + '](' + (child.getAttribute('href') || '') + ')'
        else if (tag === 'img') out += '![' + (child.getAttribute('alt') || '') + '](' + (child.getAttribute('src') || '') + ')'
        else out += inner
      }
      return out
    }

    /** One block element → markdown, or null when it carries nothing. */
    function blockToMarkdown(node) {
      if (node.nodeType === 3) {
        const text = tidy(node.textContent)
        return text === '' ? null : text
      }
      if (node.nodeType !== 1) return null
      const tag = String(node.tagName).toLowerCase()
      if (/^h[1-6]$/.test(tag)) {
        const body = tidy(inlineToMarkdown(node))
        return body === '' ? null : '#'.repeat(Number(tag.charAt(1))) + ' ' + body
      }
      if (tag === 'p' || tag === 'div') {
        const body = tidy(inlineToMarkdown(node))
        return body === '' ? null : body
      }
      if (tag === 'hr') return '---'
      if (tag === 'pre') {
        const code = String(node.textContent).replace(/\n+$/, '')
        const lang = node.getAttribute('data-lang') || ''
        return '```' + lang + '\n' + code + '\n```'
      }
      if (tag === 'blockquote') {
        const body = nodesToMarkdown(node)
        return body === '' ? null : body.split('\n').map((part) => (part === '' ? '>' : '> ' + part)).join('\n')
      }
      if (tag === 'ul' || tag === 'ol') {
        const items = []
        const children = childElements(node)
        for (let index = 0; index < children.length; index += 1) {
          const item = children[index]
          if (String(item.tagName).toLowerCase() !== 'li') continue
          const marker = tag === 'ul' ? '- ' : (index + 1) + '. '
          const parts = listItemSource(item).split('\n')
          items.push(parts.map((part, position) => (position === 0 ? marker + part : '  ' + part)).join('\n'))
        }
        return items.length === 0 ? null : items.join('\n')
      }
      if (tag === 'br') return null
      const inline = tidy(inlineToMarkdown(node))
      return inline === '' ? null : inline
    }

    /**
     * A container's block children → markdown, blocks separated by a blank line.
     * @param root - element whose childNodes are block level.
     * @returns the document source.
     */
    function nodesToMarkdown(root) {
      const blocks = []
      const children = root.childNodes === undefined ? [] : root.childNodes
      for (let index = 0; index < children.length; index += 1) {
        const block = blockToMarkdown(children[index])
        // Whitespace-only blocks are DROPPED, not kept: deleting a note's text
        // leaves the browser's empty `<div><br></div>` behind, which serializes
        // to "\n" — and a note holding a newline is not an empty note, so it
        // would neither show its hint again nor clear its stored entry.
        if (block !== null && block !== '' && block.trim() !== '') blocks.push(block)
      }
      return blocks.join('\n\n')
    }

    /** Tags that hold nothing but an empty line when the browser leaves them. */
    const LEFTOVER_TAGS = new Set(['p', 'div', 'br'])

    /**
     * Whether an editable area holds NOTHING at all — no text, and only the
     * browser's own empty-line leftovers.
     *
     * Deliberately stricter than "it serializes to nothing". An empty heading,
     * quote, list or fence serializes to nothing too, and clearing on that would
     * delete the very block the author just opened: typing `# ` would take the
     * heading away and leave the title behind as plain text. So only `<p>`,
     * `<div>` and `<br>` count as leftovers — an empty `<h1>` does not, because
     * the author put that there on purpose.
     */
    function isEmptySurface(root) {
      const children = root.childNodes
      for (let index = 0; index < children.length; index += 1) {
        const child = children[index]
        if (child.nodeType === 3) {
          if (child.textContent.trim() !== '') return false
          continue
        }
        if (child.nodeType !== 1) continue
        if (!LEFTOVER_TAGS.has(String(child.tagName).toLowerCase())) return false
        if (!isEmptySurface(child)) return false
      }
      return true
    }

    // ── markdown input rules ────────────────────────────────────────────────
    //
    // Parsing and serializing alone do NOT make the surface feel like a
    // markdown editor: they render a draft that already contains markdown, and
    // typing "- " is just two characters. These rules are what turn a prefix
    // into the structure as it is typed — the behaviour the author expects when
    // they type "- " and nothing appears to happen otherwise.

    /**
     * Block prefixes, in the order they are tried.
     *
     * The divider is first because its pattern is anchored at BOTH ends — it
     * only fires when the whole block is a divider — and `- - -` would otherwise
     * be taken by the list rule as an item whose text is `- -`.
     */
    const INPUT_RULES = [
      { pattern: /^\s*([-*_])(\s*\1){2,}\s*$/, build: () => ({ tag: 'hr', text: '' }) },
      { pattern: /^(#{1,6})\s/, build: (match, rest) => ({ tag: 'h' + match[1].length, text: rest }) },
      { pattern: /^[-*+]\s/, build: (_match, rest) => ({ tag: 'ul', text: rest }) },
      { pattern: /^\d+[.)]\s/, build: (_match, rest) => ({ tag: 'ol', text: rest }) },
      { pattern: /^>\s?/, build: (_match, rest) => ({ tag: 'blockquote', text: rest }) },
      // A fence is deliberately NOT here: its info string is only knowable when
      // the line ends, so it is converted by `closeFenceLine` on the line break.
      // Firing on the third backtick made the language the block's CONTENT
      // (`<code>js</code>`); firing on `j` left the `s` behind.
    ]

    /**
     * The editor's direct-child block holding the caret, or null when there is
     * none.
     *
     * A bare text node directly under the editor IS such a block: an empty
     * editable area keeps its first line as a text node until a line break wraps
     * it, and `applyInputRule` treats that node as a paragraph. Walking up to the
     * editor instead would skip every rule typed into an empty note — the one
     * case where the author has no other block to reach.
     */
    function caretBlock(root) {
      try {
        const selection = window.getSelection()
        if (selection === null || selection === undefined || selection.rangeCount === 0) return null
        let node = selection.getRangeAt(0).startContainer
        if (node === null || node === undefined) return null
        if (node.nodeType === 3) {
          if (node.parentNode === root) return node
          node = node.parentNode
        }
        while (node !== null && node !== undefined && node.parentNode !== root) node = node.parentNode
        if (node === null || node === undefined || node === root) return null
        return node
      } catch (error) {
        return null
      }
    }

    /**
     * Put the caret at one end of an element's contents.
     *
     * `atEnd` is false for the START, which is where an empty block's caret
     * belongs: an empty block carries a placeholder `<br>`, and collapsing to
     * the end would put the caret after it, so the first word typed would appear
     * on the line BELOW the heading it was meant to be.
     */
    function caretTo(node, atEnd) {
      try {
        const range = document.createRange()
        range.selectNodeContents(node)
        range.collapse(atEnd !== true)
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
      } catch (error) { /* the next keystroke re-anchors the caret anyway */ }
    }

    /** Put the caret at the end of an element's contents. */
    function caretToEnd(node) { caretTo(node, true) }

    /**
     * Wrap a rule's REMAINDER in the element that rule asked for, returning the
     * innermost node that should hold the caret.
     *
     * An EMPTY block gets a placeholder `<br>` and `atStart`, because a browser
     * will not hold a caret inside an empty block element. Without it the next
     * word typed lands OUTSIDE the block the author just opened — `# ` followed
     * by `Title` came out as plain text with an empty heading beside it. The
     * serializer trims the placeholder away again (`tidy`), so the source never
     * hears about it.
     *
     * @param documentRef - the block's own document.
     * @param built - `{ tag, text }` from the matched rule; `text` is what is
     * left after the prefix, which is what the block must contain.
     */
    function buildRuleBlock(documentRef, built) {
      const make = (tag) => documentRef.createElement(tag)
      const text = built.text
      /** Mark the caret's element for an empty block; see the note above. */
      const hold = (element) => {
        if (String(element.textContent) !== '') return { caret: element }
        element.appendChild(make('br'))
        return { caret: element, atStart: true }
      }
      if (built.tag === 'ul' || built.tag === 'ol') {
        const list = make(built.tag)
        const item = make('li')
        item.textContent = text
        list.appendChild(item)
        return Object.assign({ node: list }, hold(item))
      }
      if (built.tag === 'blockquote') {
        const quote = make('blockquote')
        const para = make('p')
        para.textContent = text
        quote.appendChild(para)
        return Object.assign({ node: quote }, hold(para))
      }
      if (built.tag === 'pre') {
        const pre = make('pre')
        const code = make('code')
        code.textContent = text
        if (built.lang !== undefined && built.lang !== '') pre.setAttribute('data-lang', built.lang)
        pre.appendChild(code)
        return Object.assign({ node: pre }, hold(code))
      }
      if (built.tag === 'hr') {
        // A divider is a VOID element: there is nowhere inside it for a caret to
        // live, so the rule opens a paragraph after it. Without that, the next
        // keystroke would land ABOVE the divider the author just drew, and the
        // text would come out on the wrong side of their own line.
        const rule = make('hr')
        const after = make('p')
        return Object.assign({ node: rule, tail: after }, hold(after))
      }
      const block = make(built.tag)
      block.textContent = text
      return Object.assign({ node: block }, hold(block))
    }

    /**
     * Apply one input rule to the block holding the caret.
     *
     * Only a plain block is ever converted: a paragraph, or a bare text node the
     * browser left at the top level. Anything already structured (a list, a
     * quote, a fence) is left alone, so a rule can never nest into or rewrite
     * existing markup.
     * @returns whether a rule fired.
     */
    function applyInputRule(root) {
      const block = caretBlock(root)
      if (block === null) return false
      const tag = String(block.tagName).toLowerCase()
      const plain = tag === 'p' || tag === 'div' || block.nodeType === 3
      if (!plain) return false
      const text = String(block.textContent)
      for (const rule of INPUT_RULES) {
        const match = rule.pattern.exec(text)
        if (match === null) continue
        const built = buildRuleBlock(block.ownerDocument, rule.build(match, text.slice(match[0].length)))
        root.replaceChild(built.node, block)
        // A rule may need a place for the caret that its own node cannot hold;
        // it hands that node back as a tail and the swap puts it right after.
        if (built.tail !== undefined) {
          const next = built.node.nextSibling
          if (next === null || next === undefined) root.appendChild(built.tail)
          else root.insertBefore(built.tail, next)
        }
        caretTo(built.caret, built.atStart !== true)
        return true
      }
      return false
    }

    /** A line that is nothing but a fence, with its (possibly empty) language. */
    const FENCE_LINE = /^\s*(?:```|~~~)\s*([\w+#.-]*)\s*$/

    /**
     * Turn a fence line into a code block once the line is COMPLETE.
     *
     * A fence's info string cannot be known mid-word — that is why it is not in
     * `INPUT_RULES`. The line break is the only honest signal that the author
     * finished typing it, and at that moment the caret has already moved to the
     * empty block below, so the block just finished is the one to convert.
     *
     * Guarded on the caret's block being EMPTY: that is what tells "the author
     * just pressed Enter on the fence line" apart from "the author is typing in
     * the paragraph after an old fence line", which must be left alone.
     * @returns whether a fence was closed.
     */
    function closeFenceLine(root) {
      const block = caretBlock(root)
      if (block === null || String(block.textContent) !== '') return false
      const previous = block.previousSibling
      if (previous === null || previous === undefined) return false
      // A fence line is a plain block — or, on the first line of an empty note,
      // a bare text node, because nothing has wrapped it yet. Anything already
      // structured is not a fence line and is left alone.
      if (previous.nodeType === 1) {
        const tag = String(previous.tagName).toLowerCase()
        if (tag !== 'p' && tag !== 'div') return false
      } else if (previous.nodeType !== 3) {
        return false
      }
      const match = FENCE_LINE.exec(String(previous.textContent))
      if (match === null) return false
      const built = buildRuleBlock(previous.ownerDocument, { tag: 'pre', text: '', lang: match[1] })
      root.replaceChild(built.node, previous)
      // The block the author is standing in only existed to hold the caret for
      // the line break; the caret belongs inside the code.
      root.removeChild(block)
      caretTo(built.caret, built.atStart !== true)
      return true
    }

    /**
     * Apply every input rule the caret is subject to.
     *
     * One entry point for the caller: the prefix rules rewrite the block the
     * caret is IN, and the fence rule rewrites the line the caret just LEFT, so
     * the caller must not care which one fired — only that the DOM changed and
     * the draft has to be re-serialized.
     * @returns whether the surface changed.
     */
    function applyInputRules(root) {
      return applyInputRule(root) || closeFenceLine(root)
    }

    // ── transport ───────────────────────────────────────────────────────────
    //
    // `remote.settings` is not a property of the `remote` service: every Remote
    // namespace is installed as its OWN cordis service keyed
    // `remote.<namespace>` (see `remoteServiceKey` in the gateway), and it only
    // exists on a plugin's context when that plugin declares it in `inject`.
    // Reading it through `ctx.get('remote')` therefore finds nothing — which is
    // why this half declares `remote.settings` and closes over the service
    // handed to `apply` instead of looking it up per call.
    //
    // Every entry point below also resolves to a RESULT rather than throwing.
    // A rejection that escapes into a component's `void load()` leaves the
    // panel on its loading frame forever, which is exactly the failure this
    // shape exists to prevent.

    /** Settle a call, turning a synchronous throw or a rejection into a result. */
    async function attempt(run) {
      try {
        return { ok: true, value: await run() }
      } catch (error) {
        return { ok: false, error: messageOf(error) }
      }
    }

    /**
     * Read this package's settings namespace.
     *
     * `describe` answers every namespace the deployment exposes, so one call
     * covers both "what is stored" and "may I write it".
     * @returns the stored value, or the reason it could not be read.
     */
    async function readState(settings) {
      if (settings === undefined) return { ok: false, error: TEXT.unavailable }
      const call = await attempt(() => settings.describe())
      if (!call.ok) return { ok: false, error: call.error }
      const res = call.value
      if (!res || res.ok !== true) return { ok: false, error: failureOf(res) }
      const namespaces = (res.value && res.value.namespaces) || []
      const view = namespaces.find((candidate) => candidate && candidate.ns === NS)
      if (view === undefined) {
        return { ok: false, error: '设置命名空间 "' + NS + '" 未注册：宿主行是否已挂载？' }
      }
      const value = (view.value && typeof view.value === 'object') ? view.value : {}
      // A namespace written by an OLDER host half is detectable, and worth
      // detecting: the host plugin is loaded once at profile boot, so editing
      // `src/index.js` changes nothing until DSH restarts (HMR only reloads
      // this browser bundle). Without this check the memo would fail with the
      // settings service's "Config field ... is not volatile", which reads as a
      // bug in the client rather than a stale process.
      //
      // The projected value always carries every declared field — an empty
      // `memos` still arrives as `{}` — so a missing key means the running
      // schema predates it, not that the value is simply empty.
      const staleHost = Object.prototype.hasOwnProperty.call(value, 'memos') === false
      return {
        ok: true,
        staleHost: staleHost,
        writable: res.value.writable !== false,
        prompts: Array.isArray(value.prompts) ? value.prompts : [],
        memos: (value.memos && typeof value.memos === 'object' && !Array.isArray(value.memos)) ? value.memos : {},
      }
    }

    /**
     * Merge one patch into this namespace's stored section (whole-field write).
     *
     * The revision is deliberately not sent: both composer tools and the
     * Settings page may write this entry, and a stale-revision refusal would
     * surface as a lost keystroke rather than a conflict worth resolving.
     */
    async function writeFields(settings, patch) {
      if (settings === undefined) return { ok: false, error: TEXT.unavailable }
      const call = await attempt(() => settings.update(NS, patch, undefined))
      if (!call.ok) return { ok: false, error: call.error }
      if (!call.value || call.value.ok !== true) return { ok: false, error: failureOf(call.value) }
      return { ok: true }
    }

    /**
     * Apply one path-addressed edit (partial write).
     *
     * This is what makes per-project memos safe: the op resolves against the
     * section as STORED, so writing one project's note cannot clobber a
     * project the caller never read — which a whole-field write of the memos
     * map would do whenever two sessions write at nearly the same moment.
     */
    async function writePath(settings, path, value, remove) {
      if (settings === undefined) return { ok: false, error: TEXT.unavailable }
      const op = remove ? { op: 'unset', path: path } : { op: 'set', path: path, value: value }
      const call = await attempt(() => settings.mutate(NS, [op], undefined))
      if (!call.ok) return { ok: false, error: call.error }
      if (!call.value || call.value.ok !== true) return { ok: false, error: failureOf(call.value) }
      return { ok: true }
    }

    function messageOf(error) {
      return error instanceof Error ? error.message : String(error)
    }

    function failureOf(res) {
      const error = res && res.error
      return (error && error.message) || '设置写入被拒绝'
    }

    /**
     * Copy text, falling back for the non-secure origins where
     * `navigator.clipboard` is undefined — the LAN URL this deployment is also
     * reachable on is exactly that case.
     */
    async function copyText(text) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch (error) { /* fall through to the legacy path */ }
      try {
        const scratch = document.createElement('textarea')
        scratch.value = text
        scratch.setAttribute('readonly', '')
        scratch.style.position = 'fixed'
        scratch.style.top = '-1000px'
        scratch.style.opacity = '0'
        document.body.appendChild(scratch)
        scratch.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(scratch)
        return ok
      } catch (error) {
        return false
      }
    }

    // ── shared store ────────────────────────────────────────────────────────
    // One store per plugin instance, so both composer tools agree on the
    // namespace contents and a write from either is visible to the other. It
    // carries no per-tool status: each tool owns its own save indicator, so a
    // prompt save can never surface as the memo's "已保存".
    function createStore(settings) {
      // The snapshot is REPLACED on every publish, never mutated in place.
      // React bails out of a `useState` write whose value is the same
      // reference, so an in-place store would publish correctly and still
      // leave every subscribed component frozen on its first snapshot — the
      // panel that renders "读取中…" once and never leaves it.
      let current = {
        status: 'idle',
        writable: true,
        staleHost: false,
        prompts: [],
        memos: {},
        error: null,
      }
      const listeners = new Set()

      const publish = (patch) => {
        current = Object.assign({}, current, patch)
        for (const listener of Array.from(listeners)) listener()
      }

      return {
        get: () => current,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        async load() {
          if (current.status === 'loading') return
          publish({ status: 'loading' })
          // `readState` already answers with a result instead of throwing; the
          // guard here is the last line of defence, because a rejection that
          // escaped would strand the panel on the loading frame with no way
          // back — the guard above refuses every later attempt.
          let result
          try {
            result = await readState(settings)
          } catch (error) {
            result = { ok: false, error: messageOf(error) }
          }
          if (result.ok) {
            publish({
              status: 'ready', writable: result.writable, staleHost: result.staleHost === true,
              prompts: result.prompts, memos: result.memos, error: null,
            })
          } else {
            publish({ status: 'error', error: result.error })
          }
        },
        /**
         * Replace `prompts` wholesale, optimistically; a rejection rolls the
         * list back to the last value read from the host.
         * @returns the write result.
         */
        async savePrompts(prompts) {
          const before = current.prompts
          publish({ prompts: prompts, error: null })
          const result = await writeFields(settings, { prompts: prompts })
          if (!result.ok) publish({ prompts: before, error: result.error })
          return result
        },
        /**
         * Write ONE project's memo, optimistically; a rejection rolls that
         * project's entry back.
         * @returns the write result.
         */
        async saveMemo(projectKey, text) {
          const before = current.memos
          const next = Object.assign({}, before)
          if (text === '') delete next[projectKey]
          else next[projectKey] = text
          publish({ memos: next, error: null })
          const result = await writePath(settings, ['memos', projectKey], text, text === '')
          if (!result.ok) publish({ memos: before, error: result.error })
          return result
        },
      }
    }

    /** Subscribe a component to the plugin-scoped store. */
    function useStore(store) {
      const [snapshot, setSnapshot] = React.useState(store.get())
      React.useEffect(() => store.subscribe(() => setSnapshot(store.get())), [store])
      return snapshot
    }

    // ── panel plumbing ──────────────────────────────────────────────────────

    /**
     * Anchor a fixed-position panel above its trigger.
     *
     * The panel is `position: fixed` rather than absolutely positioned inside
     * the composer: the input card clips its own overflow, so an in-flow
     * popover would be cut off. Placement is measured from the trigger rect
     * and re-run on resize and on any ancestor scroll.
     */
    function useAnchor(open, triggerRef) {
      const [rect, setRect] = React.useState(null)
      React.useEffect(() => {
        if (!open) return undefined
        const place = () => {
          const node = triggerRef.current
          if (node === null || node === undefined) return
          const box = node.getBoundingClientRect()
          setRect({ left: box.left, bottom: window.innerHeight - box.top })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open, triggerRef])
      return rect
    }

    /** Panel shell: anchored frame plus outside-pointer and Escape dismissal. */
    function Panel(props) {
      const panelRef = React.useRef(null)
      const triggerRef = props.triggerRef
      const onClose = props.onClose

      React.useEffect(() => {
        if (!props.open) return undefined
        const onPointerDown = (event) => {
          const panel = panelRef.current
          const trigger = triggerRef.current
          if (panel !== null && panel.contains(event.target)) return
          if (trigger !== null && trigger !== undefined && trigger.contains(event.target)) return
          onClose()
        }
        const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [props.open, onClose, triggerRef])

      const rect = useAnchor(props.open, triggerRef)
      if (!props.open || rect === null) return null

      const width = props.width || 360
      const margin = 8
      const maxLeft = Math.max(margin, window.innerWidth - width - margin)
      const left = Math.min(Math.max(margin, rect.left), maxLeft)

      const panel = React.createElement('div', {
        ref: panelRef,
        className: 'devt-panel',
        style: { left: left + 'px', bottom: (rect.bottom + 6) + 'px', width: width + 'px' },
        role: 'dialog',
      }, props.children)

      // Portaled out of the composer subtree; see the ReactDOM import for why
      // a fixed-position child of that subtree cannot win the paint order.
      return ReactDOM.createPortal(panel, document.body)
    }

    // ── 快捷提示词 ──────────────────────────────────────────────────────────

    function PromptsTool(props) {
      const store = props.store
      const state = useStore(store)

      // Unconditional: `useInput` is part of the session standard kit every
      // `conversation.input.left` entry receives. The fallback keeps the
      // component renderable if a future composition drops it without making
      // the hook call itself conditional.
      const useInput = props.useInput
      const draft = (typeof useInput === 'function' ? useInput : fallbackUseInput)((s) => s.draft)

      const [open, setOpen] = React.useState(false)
      const [editing, setEditing] = React.useState(null)
      const [confirmId, setConfirmId] = React.useState(null)
      const [flash, setFlash] = React.useState(null)
      const [saveState, setSaveState] = React.useState('idle')
      const triggerRef = React.useRef(null)

      // Load once on mount so an empty library can be hinted before opening,
      // and again on open so an edit made in Settings is picked up.
      React.useEffect(() => { void store.load() }, [store])
      React.useEffect(() => { if (open) void store.load() }, [open, store])

      const close = React.useCallback(() => {
        setOpen(false)
        setEditing(null)
        setConfirmId(null)
        setFlash(null)
      }, [])

      const inputActions = props.inputActions

      /** Write one prompt into the composer, after whatever draft is there. */
      const insertIntoComposer = (prompt) => {
        if (!inputActions || typeof inputActions.setDraft !== 'function') {
          setFlash({ kind: 'err', text: TEXT.writeNeedSession })
          return
        }
        const current = typeof draft === 'string' ? draft : ''
        inputActions.setDraft(current.trim() === '' ? prompt.body : current.replace(/\s+$/, '') + '\n\n' + prompt.body)
        close()
      }

      const onCopy = async (prompt) => {
        const ok = await copyText(prompt.body)
        setFlash(ok ? { kind: 'ok', text: TEXT.copied, id: prompt.id } : { kind: 'err', text: TEXT.copyFail })
        if (ok) setTimeout(() => setFlash((held) => (held && held.id === prompt.id ? null : held)), 1400)
      }

      const onDelete = async (id) => {
        const next = state.prompts.filter((prompt) => prompt.id !== id)
        setConfirmId(null)
        setSaveState('saving')
        const result = await store.savePrompts(next)
        setSaveState(result.ok ? 'saved' : 'error')
      }

      const onSaveEdit = async () => {
        const title = (editing.title || '').trim()
        const body = (editing.body || '').trim()
        if (title === '' || body === '') {
          setEditing(Object.assign({}, editing, { invalid: title === '' ? 'title' : 'body' }))
          return
        }
        const list = state.prompts.slice()
        if (editing.id === null) list.push({ id: newId(), title: title, body: body })
        else {
          const index = list.findIndex((prompt) => prompt.id === editing.id)
          if (index >= 0) list[index] = { id: editing.id, title: title, body: body }
          else list.push({ id: editing.id, title: title, body: body })
        }
        setEditing(null)
        setSaveState('saving')
        const result = await store.savePrompts(list)
        setSaveState(result.ok ? 'saved' : 'error')
      }

      const rows = []

      if (editing !== null) {
        rows.push(React.createElement('div', { key: 'form', className: 'devt-field' },
          React.createElement('div', { className: 'devt-label' }, TEXT.titleField),
          React.createElement('input', {
            className: 'devt-input',
            value: editing.title,
            placeholder: TEXT.titlePlaceholder,
            autoFocus: true,
            onChange: (event) => setEditing(Object.assign({}, editing, { title: event.target.value, invalid: null })),
          }),
          editing.invalid === 'title' ? React.createElement('div', { className: 'devt-note err' }, TEXT.needTitle) : null,
          React.createElement('div', { className: 'devt-label' }, TEXT.bodyField),
          React.createElement('textarea', {
            className: 'devt-area',
            style: { minHeight: '132px' },
            value: editing.body,
            placeholder: TEXT.bodyPlaceholder,
            onChange: (event) => setEditing(Object.assign({}, editing, { body: event.target.value, invalid: null })),
          }),
          editing.invalid === 'body' ? React.createElement('div', { className: 'devt-note err' }, TEXT.needBody) : null,
        ))
      } else if (state.status === 'loading' && state.prompts.length === 0) {
        rows.push(React.createElement('div', { key: 'loading', className: 'devt-empty' }, '读取中…'))
      } else if (state.prompts.length === 0) {
        rows.push(React.createElement('div', { key: 'empty', className: 'devt-empty' },
          React.createElement('div', null, TEXT.emptyPrompts),
          React.createElement('div', null, TEXT.emptyPromptsHint)))
      } else {
        state.prompts.forEach((prompt) => {
          const confirming = confirmId === prompt.id
          const copied = flash !== null && flash.id === prompt.id
          rows.push(React.createElement('div', { key: String(prompt.id), className: 'devt-row' },
            React.createElement('div', {
              className: 'devt-rowmain',
              title: prompt.body,
              onClick: () => insertIntoComposer(prompt),
            },
              React.createElement('div', { className: 'devt-rowtitle' }, prompt.title || prompt.body.slice(0, 24)),
              React.createElement('div', { className: 'devt-rowbody' }, prompt.body),
            ),
            React.createElement('div', { className: 'devt-rowacts' }, confirming
              ? [
                React.createElement('button', {
                  key: 'yes', className: 'devt-btn2 danger', onClick: () => void onDelete(prompt.id),
                }, TEXT.confirmYes),
                React.createElement('button', {
                  key: 'no', className: 'devt-btn2', onClick: () => setConfirmId(null),
                }, TEXT.confirmNo),
              ]
              : [
                React.createElement('button', {
                  key: 'insert', className: 'devt-ibtn', title: TEXT.insert,
                  onClick: () => insertIntoComposer(prompt),
                }, React.createElement(IconInsert)),
                React.createElement('button', {
                  key: 'copy',
                  className: copied ? 'devt-ibtn ok' : 'devt-ibtn',
                  title: copied ? TEXT.copied : TEXT.copy,
                  onClick: () => void onCopy(prompt),
                }, copied ? React.createElement(IconCheck) : React.createElement(IconCopy)),
                React.createElement('button', {
                  key: 'edit', className: 'devt-ibtn', title: TEXT.edit,
                  onClick: () => setEditing({ id: prompt.id, title: prompt.title, body: prompt.body, invalid: null }),
                }, React.createElement(IconEdit)),
                React.createElement('button', {
                  key: 'del', className: 'devt-ibtn danger', title: TEXT.del,
                  onClick: () => setConfirmId(prompt.id),
                }, React.createElement(IconTrash)),
              ])))
        })
      }

      const footer = editing !== null
        ? [
          React.createElement('button', { key: 'save', className: 'devt-btn2 primary', onClick: () => void onSaveEdit() }, TEXT.save),
          React.createElement('button', { key: 'cancel', className: 'devt-btn2', onClick: () => setEditing(null) }, TEXT.cancel),
        ]
        : [
          React.createElement('button', {
            key: 'add',
            className: 'devt-btn2',
            disabled: state.writable === false,
            onClick: () => setEditing({ id: null, title: '', body: '', invalid: null }),
          }, React.createElement(IconPlus), TEXT.add),
        ]

      const status = flash !== null
        ? React.createElement('div', { className: flash.kind === 'err' ? 'devt-note err' : 'devt-note dim' }, flash.text)
        : null

      const saveLabel = saveState === 'saving' ? TEXT.saving : (saveState === 'saved' ? TEXT.saved : '')

      return React.createElement(React.Fragment, null,
        React.createElement('button', {
          ref: triggerRef,
          className: open ? 'devt-btn open' : 'devt-btn',
          title: TEXT.promptsTitle,
          onClick: () => { if (open) close(); else setOpen(true) },
        },
          React.createElement(IconPrompts),
          React.createElement('span', null, TEXT.promptsTitle),
        ),
        React.createElement(Panel, { open: open, onClose: close, triggerRef: triggerRef, width: 380 },
          React.createElement('div', { className: 'devt-head' },
            React.createElement('div', { className: 'devt-title' }, TEXT.promptsTitle),
            React.createElement('div', { className: 'devt-sub' }, state.prompts.length > 0 ? state.prompts.length + ' 条' : ''),
          ),
          status,
          state.error !== null ? React.createElement('div', { className: 'devt-note err' }, state.error) : null,
          React.createElement('div', { className: 'devt-body' }, rows),
          React.createElement('div', { className: 'devt-foot' },
            React.createElement('div', null, footer),
            React.createElement('div', { className: 'devt-sub' }, saveLabel),
          ),
        ),
      )
    }

    // ── 备忘录 ──────────────────────────────────────────────────────────────

    function MemoTool(props) {
      const store = props.store
      const state = useStore(store)
      const sessionId = props.sessionId

      // The session's working directory IS the project: the product reads it
      // the same way to decide which workspace a Session belongs to, and it is
      // the one identity every Session in one directory shares. A session with
      // no directory yet falls back to its own id, so the note keeps working
      // instead of silently disappearing.
      const useSessions = props.useSessions
      const cwd = (typeof useSessions === 'function' ? useSessions : fallbackUseSessions)((list) => {
        const entry = (list && list.byId && sessionId !== undefined) ? list.byId[sessionId] : undefined
        return entry ? entry.cwd : undefined
      })
      const projectKey = (typeof cwd === 'string' && cwd !== '')
        ? cwd
        : (sessionId === undefined ? undefined : 'session:' + String(sessionId))
      const projectName = (() => {
        if (typeof cwd !== 'string' || cwd === '') return ''
        const parts = cwd.split('/').filter(Boolean)
        return parts.length > 0 ? parts[parts.length - 1] : cwd
      })()

      const [open, setOpen] = React.useState(false)
      const [text, setText] = React.useState(null)
      const [phase, setPhase] = React.useState('idle')
      const [errorText, setErrorText] = React.useState(null)
      const [confirmClear, setConfirmClear] = React.useState(false)
      const triggerRef = React.useRef(null)
      const timerRef = React.useRef(null)
      const editorRef = React.useRef(null)
      // The draft the DOM was last built from. It is what tells this tool's own
      // echo apart from a real external change: the input handler stores the
      // serialized draft here BEFORE the store round-trips it back, so an echo
      // compares equal and the surface is left alone.
      const emittedRef = React.useRef(null)

      // Fresh reads for the timer and close paths, which must not re-create
      // themselves on every keystroke just to see current state.
      const stateRef = React.useRef(state)
      stateRef.current = state

      React.useEffect(() => { void store.load() }, [store])

      // Opening — and any change of project — re-reads the namespace, so the
      // panel always starts from what the host actually holds for THIS project.
      React.useEffect(() => {
        if (!open) return
        void store.load()
        setText(null)
        setPhase('idle')
        setErrorText(null)
        setConfirmClear(false)
        // The surface is unmounted while the panel is closed, so its DOM is gone
        // and the next open MUST rebuild it even when the draft is unchanged:
        // without this, reopening a memo would show an empty editor over it.
        emittedRef.current = null
      }, [open, store, projectKey])

      const heldRaw = (projectKey !== undefined && Object.prototype.hasOwnProperty.call(state.memos, projectKey))
        ? state.memos[projectKey]
        : ''
      const held = typeof heldRaw === 'string' ? heldRaw : ''
      const current = text === null ? held : text

      const textRef = React.useRef(current)
      textRef.current = current
      const projectRef = React.useRef(projectKey)
      projectRef.current = projectKey

      /**
       * Write the current draft now, cancelling any pending debounce.
       *
       * The no-op check reads the STORE rather than the draft ref, because the
       * optimistic publish already moved the store: a blur following a
       * debounce therefore sees no difference and the value is written once.
       */
      const flush = () => {
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null }
        const key = projectRef.current
        if (key === undefined) return
        const value = textRef.current
        const known = Object.prototype.hasOwnProperty.call(stateRef.current.memos, key)
          ? stateRef.current.memos[key]
          : ''
        if (value === known) {
          // Nothing to write: the draft already IS the stored value — which is
          // what an empty note looks like, since clearing one stores nothing.
          // Settle the status rather than sitting on 未保存 forever.
          setPhase((now) => (now === 'dirty' || now === 'saving' ? 'saved' : now))
          return
        }
        setPhase('saving')
        setErrorText(null)
        void store.saveMemo(key, value).then((result) => {
          if (result.ok) { setPhase('saved'); return }
          setPhase('error')
          setErrorText(result.error)
          setText(null)
        })
      }
      const flushRef = React.useRef(flush)
      flushRef.current = flush

      const schedule = () => {
        if (timerRef.current !== null) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => { timerRef.current = null; flushRef.current() }, 900)
      }

      // The pending debounce is dropped on unmount; the close path has already
      // flushed, and the panel cannot be dismissed without going through it.
      React.useEffect(() => () => {
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null }
      }, [])

      const close = React.useCallback(() => {
        setOpen(false)
        flushRef.current()
      }, [])

      /**
       * Build the editable surface from the draft.
       *
       * The surface is UNCONTROLLED — React never renders its children, because
       * re-rendering them on every keystroke would reset the caret to the start
       * of the box. This effect is the only writer, and it stays out of the way
       * whenever the DOM already represents the draft: an echo of this tool's
       * own typing leaves `emittedRef` equal to `current`, so the caret, the
       * selection and the scroll position all survive the re-render.
       */
      React.useEffect(() => {
        const editor = editorRef.current
        if (editor === null || !open) return
        if (emittedRef.current === current) return
        const html = markdownToHtml(current)
        if (editor.innerHTML !== html) editor.innerHTML = html
        emittedRef.current = current
      })

      // Focus lands in the note when the panel opens, so a memo is one click
      // away from typing. A stale host cannot accept the write at all, so the
      // surface is left unfocusable rather than collecting text that is lost.
      React.useEffect(() => {
        if (!open || state.staleHost === true) return
        const editor = editorRef.current
        if (editor === null) return
        // Focus alone puts the caret at the start of the note, which is the
        // wrong end for a scratchpad: opening a memo means adding to it.
        editor.focus()
        caretToEnd(editor)
      }, [open, state.staleHost, projectKey])

    /**
     * Re-serialize the surface on every edit.
     *
     * The draft in the store is always markdown source, never markup: the
     * surface is a view of it that happens to be editable, which is what lets
     * one box be both the editor and the rendered note.
     *
     * The input rule runs on paste too. Skipping it would leave the surface
     * showing something the source does not mean — a pasted `- a` would sit
     * there as text while the note, being markdown, came back as a list — and
     * the rule only ever produces what that source would parse to anyway.
     *
     * It does NOT run mid-composition: an input method owns that node until it
       * commits, and replacing the node under it would take the composition with
       * it. Serializing is still safe — the echo guard leaves the composing node
       * alone, and the next keystroke writes the committed text.
       */
      const onInput = (event) => {
        const editor = event.currentTarget
        const composing = event.nativeEvent !== undefined && event.nativeEvent.isComposing === true
        if (!composing) applyInputRules(editor)
        const source = nodesToMarkdown(editor)
        // An emptied surface usually keeps a stray `<br>` behind, which would
        // both serialize to nothing and hide the placeholder. Clearing it keeps
        // "empty" meaning empty in every direction — but only when the surface
        // really holds nothing, or the empty block the author just opened (an
        // empty heading, an empty quote) is what gets cleared instead.
        if (source === '' && isEmptySurface(editor)) editor.innerHTML = ''
        emittedRef.current = source
        setText(source)
        setPhase('dirty')
        schedule()
      }

      const onClear = () => {
        if (!confirmClear) {
          setConfirmClear(true)
          setTimeout(() => setConfirmClear(false), 3000)
          return
        }
        setConfirmClear(false)
        if (timerRef.current !== null) { clearTimeout(timerRef.current); timerRef.current = null }
        setText('')
        setPhase('saving')
        setErrorText(null)
        void store.saveMemo(projectRef.current, '').then((result) => {
          if (result.ok) { setPhase('saved'); return }
          setPhase('error')
          setErrorText(result.error)
          setText(null)
        })
      }

      const label = phase === 'dirty' ? TEXT.dirty
        : phase === 'saving' ? TEXT.saving
          : phase === 'saved' ? TEXT.saved
            // Nothing typed yet: a note that is already stored IS saved, and
            // saying so is what makes the footer readable at a glance instead of
            // looking like it has no status at all.
            : (held.trim() === '' ? '' : TEXT.saved)
      const hasMemo = held.trim() !== ''

      return React.createElement(React.Fragment, null,
        React.createElement('button', {
          ref: triggerRef,
          className: (open ? 'devt-btn open' : 'devt-btn') + (!hasMemo || open ? '' : ' devt-dot'),
          title: TEXT.memoTitle,
          onClick: () => { if (open) close(); else setOpen(true) },
        },
          React.createElement(IconMemo),
          React.createElement('span', null, TEXT.memoTitle),
        ),
        React.createElement(Panel, { open: open, onClose: close, triggerRef: triggerRef, width: 420 },
          React.createElement('div', { className: 'devt-head' },
            React.createElement('div', { className: 'devt-title' }, TEXT.memoTitle),
            React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: '0' } },
              projectName === ''
                ? null
                : React.createElement('div', {
                  className: 'devt-sub',
                  title: typeof cwd === 'string' ? cwd : '',
                }, TEXT.project + '：' + projectName),
            ),
          ),
          state.error !== null ? React.createElement('div', { className: 'devt-note err' }, state.error) : null,
          // Only when it says something the line above does not: a store-level
          // failure and this tool's own failure are usually the same text, and
          // printing it twice reads as two separate problems.
          errorText !== null && errorText !== state.error
            ? React.createElement('div', { className: 'devt-note err' }, errorText)
            : null,
          state.staleHost ? React.createElement('div', { className: 'devt-note err' }, TEXT.staleHost) : null,
          // The one surface. It carries NO children: the effect above fills it
          // and re-serializes it, so React and the browser are never both
          // writing this subtree. Markdown typed here renders in place — there
          // is no second view to switch to.
          React.createElement('div', { className: 'devt-field' },
            React.createElement('div', {
              ref: editorRef,
              className: 'devt-editor',
              // React takes `contentEditable` as a STRING, written the way the
              // attribute itself is — and no children are passed, so React
              // never has to reconcile a subtree it did not create.
              contentEditable: state.staleHost === true ? 'false' : 'true',
              role: 'textbox',
              'aria-multiline': 'true',
              'aria-label': TEXT.memoTitle,
              'data-placeholder': state.staleHost === true ? '' : TEXT.emptyMemo,
              onInput: onInput,
              onBlur: () => flushRef.current(),
            }),
          ),
          React.createElement('div', { className: 'devt-foot' },
            React.createElement('div', { className: 'devt-sub' }, state.staleHost ? '' : label),
            React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              React.createElement('div', { className: 'devt-sub' }, current.length + ' 字'),
              current === ''
                ? null
                : React.createElement('button', {
                  className: confirmClear ? 'devt-btn2 danger' : 'devt-btn2',
                  onClick: onClear,
                }, confirmClear ? TEXT.clearConfirm : TEXT.clear),
            ),
          ),
        ),
      )
    }

    /** Stand-in input selector for a composition that supplies no `useInput`. */
    function fallbackUseInput(selector) {
      return selector({ draft: '' })
    }

    /** Stand-in session-list selector for a composition that supplies no `useSessions`. */
    function fallbackUseSessions(selector) {
      return selector({ byId: {} })
    }

    /** Client-minted prompt identity; uniqueness only has to hold inside one list. */
    function newId() {
      return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    }

    // ── dev-mode gate ───────────────────────────────────────────────────────

    /**
     * The preset the Session is currently running, or undefined when none is
     * recorded yet.
     *
     * Read from `sessions.byId[id].projectionValues.agentPreset` — the exact
     * field the product's own preset chip reads, so the header and these tools
     * can never disagree about which mode a Session is in. The projection is
     * advanced by `agent-preset/selected` events, so switching a Session's
     * preset updates this without a reload.
     */
    function useSessionPreset(sessionId, useSessions) {
      const select = typeof useSessions === 'function' ? useSessions : fallbackUseSessions
      return select((state) => {
        const entry = (state && state.byId && sessionId !== undefined) ? state.byId[sessionId] : undefined
        const values = entry === undefined ? undefined : entry.projectionValues
        const value = values === undefined ? undefined : values.agentPreset
        return typeof value === 'string' ? value : undefined
      })
    }

    /**
     * Wrap a composer entry so it renders only inside the `dev` preset.
     *
     * The gate is a render-time branch, never a registration decision: the
     * slot entries stay registered for every Session, and a Session that
     * switches into (or out of) `dev` grows or drops the tools on the next
     * render. The hook is called unconditionally, which the rules of hooks
     * require; only the `return null` below is conditional.
     *
     * The host row that owns the storage namespace deliberately stays in the
     * global composition — this gates the UI, not the data.
     */
    function devOnly(render) {
      return (props) => {
        const preset = useSessionPreset(props.sessionId, props.useSessions)
        if (preset !== 'dev') return null
        return render(props)
      }
    }

    // ── failed-turn retry ───────────────────────────────────────────────────
    //
    // A failed turn leaves a `turn-error` row in the transcript that is pure
    // information: to recover, the author has to type "继续" into the composer
    // and send it — which is what the product's own max-tokens notice tells them
    // to do. Mobile keyboards and long sessions make that friction very visible,
    // so the row gets a button that sends the continuation itself.
    //
    // WHY REPLACING THE ROW IS THE RIGHT SEAM: `conversation.chat.node` is a
    // KEYED slot keyed by `ChatNodeKind`, and its published contract says
    // "registering an already-occupied key replaces that occupant". Entries at
    // the same key must sit at DIFFERENT priorities (ascending, lowest renders;
    // an equal priority THROWS), which is why this registers at -1. The same
    // machinery is the safety net: a crashing entry ABDICATES and the shipped
    // renderer takes the row back, so the worst case of a bug here is the normal
    // error row, never a lost message.

    /** What the retry sends: exactly what a person would type. */
    const RETRY_TEXT = '继续'

    /**
     * Failure codes whose retry cannot work — the next prompt would fail the
     * same way, so a button that instantly fails again is worse than no button.
     */
    const RETRY_REFUSED = new Set(['ACCOUNT_SIGNED_OUT', 'ACCOUNT_SIGN_IN_REQUIRED', 'AUTH'])

    /** The shipped row's own code → message resolution, mirrored (see below). */
    function failureTextOf(data) {
      const code = data.code
      if (code === 'ACCOUNT_SIGNED_OUT') return TEXT.failureSignedOut
      if (code === 'INTERRUPTED') return TEXT.failureInterrupted
      if (code === 'ACCOUNT_SIGN_IN_REQUIRED') return TEXT.failureSignInRequired
      if (code === 'QUOTA' || code === 'ACCOUNT_QUOTA') return TEXT.failureQuota
      if (code === 'AUTH') return TEXT.failureAuth
      return String(data.message === undefined ? '' : data.message)
    }

    /**
     * The live session behind a chat, resolved at click time.
     *
     * Never cached: a Session can be re-bound (reconnect, reopen) and a stale
     * handle would send into the void. `prompt` is the very call the composer's
     * own send makes.
     */
    function resolveSession(sessions, sessionId) {
      if (sessions === undefined || sessions === null || sessionId === undefined) return undefined
      try {
        const binding = typeof sessions.binding === 'function' ? sessions.binding(sessionId) : undefined
        const session = (binding === undefined || binding === null) ? undefined : binding.session
        return (session !== undefined && session !== null && typeof session.prompt === 'function')
          ? session
          : undefined
      } catch (error) {
        return undefined
      }
    }


    /** Why a session prompt failed, in the row's own words. */
    function promptFailureOf(outcome) {
      if (outcome === undefined || outcome === null) return TEXT.retryFailed
      if (outcome.error === undefined || outcome.error === null) return TEXT.retryFailed
      const message = outcome.error.message
      return typeof message === 'string' && message !== '' ? message : TEXT.retryFailed
    }

    /**
     * The `turn-error` row, with a retry button on its right.
     *
     * Props are the slot's documented currency for a chat node view: `node`
     * (the Chat node, whose `data` carries the failure), `sessionId`, and the
     * session/chat hooks. The sessions service comes from this plugin's own
     * context, so the click path does not depend on any view being mounted.
     */
    function TurnErrorRow(props) {
      const data = (props.node !== undefined && props.node !== null && props.node.data !== undefined)
        ? props.node.data
        : {}
      const code = data.code
      const [phase, setPhase] = React.useState('idle')
      const [failure, setFailure] = React.useState(null)

      // The newest turn of this chat. A failure from ten turns ago must not
      // offer a button that continues the conversation from where it is NOW —
      // that would look like retrying at the failure and behave like typing
      // "继续" into an unrelated point of the session.
      const useChat = props.useChat
      const latestTurn = typeof useChat === 'function'
        ? useChat((snapshot) => {
          const timeline = snapshot === undefined ? undefined : snapshot.timeline
          const order = timeline === undefined ? undefined : timeline.turnOrder
          return Array.isArray(order) && order.length > 0 ? order[order.length - 1] : undefined
        })
        : undefined

      // Nothing to retry while a turn is already running: the send would either
      // queue behind it or be refused.
      const useSession = props.useSession
      const running = typeof useSession === 'function'
        ? useSession((snapshot) => snapshot !== undefined && snapshot.running === true)
        : false

      const latest = latestTurn === undefined || data.turn === undefined || latestTurn === data.turn
      const offered = latest && RETRY_REFUSED.has(code) === false
      const busy = phase === 'sending'

      const retry = () => {
        if (busy) return
        const session = resolveSession(props.sessions, props.sessionId)
        if (session === undefined) {
          setPhase('failed')
          setFailure(TEXT.retryUnavailable)
          return
        }
        setPhase('sending')
        setFailure(null)
        let result
        try {
          result = session.prompt([{ type: 'text', text: RETRY_TEXT }], 'queue')
        } catch (error) {
          setPhase('failed')
          setFailure(messageOf(error))
          return
        }
        void Promise.resolve(result).then(
          (outcome) => {
            if (outcome !== undefined && outcome !== null && outcome.ok === true) { setPhase('idle'); return }
            setPhase('failed')
            setFailure(promptFailureOf(outcome))
          },
          (error) => {
            setPhase('failed')
            setFailure(messageOf(error))
          },
        )
      }

      return React.createElement('div', { className: 'devt-errrow', role: 'status' },
        React.createElement('span', { className: 'devt-errdot', 'aria-hidden': 'true' }),
        React.createElement('div', { className: 'devt-errcopy' },
          React.createElement('span', { className: 'devt-errtitle' },
            // The shipped row renames its own title for a turn that was stopped
            // rather than broken; keeping that is the difference between a
            // replacement and a downgrade.
            code === 'ACCOUNT_SIGNED_OUT' || code === 'INTERRUPTED' ? TEXT.taskStopped : TEXT.turnError),
          React.createElement('span', { className: 'devt-errmsg' }, failureTextOf(data)),
          failure === null ? null : React.createElement('div', { className: 'devt-errfail' }, failure),
        ),
        React.createElement('div', { className: 'devt-errtail' },
          // Same rule as the shipped row: the code chip is hidden for a turn the
          // process itself interrupted, where the code says nothing useful.
          code !== undefined && code !== 'INTERRUPTED'
            ? React.createElement('code', { className: 'devt-errcode' }, String(code))
            : null,
          offered && running !== true
            ? React.createElement('button', {
              type: 'button',
              className: 'devt-retry',
              disabled: busy,
              title: TEXT.retryTitle,
              onClick: retry,
            }, busy ? TEXT.retrying : TEXT.retry)
            : null,
        ),
      )
    }

    // ── registration ────────────────────────────────────────────────────────

    const apply = (ctx) => {
      const slots = ctx.get('slots')
      if (slots === undefined) return

      // Reached through the injected namespace service, exactly as the shipped
      // settings consumers do. Both spellings are tried because a key with a
      // dot is a legal service name but only the bracket form is guaranteed.
      const settings = ctx['remote.settings'] !== undefined
        ? ctx['remote.settings']
        : (ctx.remote === undefined ? undefined : ctx.remote.settings)

      // The client session face: the retry button sends through the very call
      // the composer's own send makes (`ISession.prompt(content, mode)`). Read
      // off the plugin context so the click path does not depend on any view
      // being mounted.
      const sessions = ctx.get('sessions') !== undefined ? ctx.get('sessions') : ctx.sessions

      // Composition plugins get no `styles` symbol, so the sheet is installed
      // by hand under one data attribute. An existing tag is REWRITTEN rather
      // than skipped: on an HMR reload this plugin's `apply` runs again in the
      // same document, and skipping would leave the previous stylesheet in
      // place, so a style edit would appear to do nothing until a full page
      // refresh.
      try {
        if (typeof document !== 'undefined' && document.head) {
          let tag = document.querySelector('style[data-devtools]')
          if (tag === null) {
            tag = document.createElement('style')
            tag.setAttribute('data-devtools', '@orange/dsh-dev-tools')
            document.head.appendChild(tag)
          }
          if (tag.textContent !== CSS) tag.textContent = CSS
        }
      } catch (error) { /* an unstyled panel is still usable */ }

      const store = createStore(settings)

      // Left end of the composer tool row: the prompt library. A fresh `id`
      // adds a cell beside the shipped chrome rather than replacing anything.
      // Both entries are wrapped in `devOnly`, so they exist only for Sessions
      // running the `dev` preset.
      slots.inject('conversation.input.left', () => slots.register(
        { name: 'conversation.input.left', id: 'dev-tools-prompts', order: 40 },
        devOnly((props) => React.createElement(PromptsTool, {
          store: store,
          useInput: props.useInput,
          inputActions: props.inputActions,
        })),
      ))

      // Right end of the same row, next to the send button: the sticky note,
      // keyed by the session's project directory.
      slots.inject('conversation.input.right', () => slots.register(
        { name: 'conversation.input.right', id: 'dev-tools-memo', order: 40 },
        devOnly((props) => React.createElement(MemoTool, {
          store: store,
          sessionId: props.sessionId,
          useSessions: props.useSessions,
        })),
      ))

      // The failed-turn row. NOT gated on the `dev` preset: a provider failure
      // is not a dev-mode concern, and this is exactly the moment where the
      // other two tools are irrelevant.
      //
      // `priority: -1` is load-bearing, not decoration. A keyed cell sorts its
      // entries ascending and renders the lowest, and registering at an already
      // occupied priority THROWS — so priority 0 would throw at boot (talking
      // the prompts and memo tools down with it), while -1 shadows the shipped
      // row and leaves it installed as the abdication fallback.
      try {
        slots.inject('conversation.chat.node', () => slots.register(
          { name: 'conversation.chat.node', key: 'turn-error', priority: -1 },
          (props) => React.createElement(TurnErrorRow, {
            node: props.node,
            sessionId: props.sessionId,
            sessions: sessions,
            useChat: props.useChat,
            useSession: props.useSession,
          }),
        ))
      } catch (error) {
        // A product that reshaped this slot must cost the retry button, not the
        // composer tools: the shipped row keeps rendering on its own.
        console.warn('@orange/dsh-dev-tools: failed-turn retry is unavailable —', error)
      }
    }

    // The markdown core lives in this closure, and the bundle ships as one
    // pre-wrapped file with no module channel of its own, so `test/markdown.test.mjs`
    // has no other way to reach the parser and the serializer it has to agree
    // with. Cordis reads the keys it knows and ignores the rest.
    const internals = {
      markdownToHtml,
      nodesToMarkdown,
      applyInputRules,
      isEmptySurface,
      TurnErrorRow,
      failureTextOf,
      RETRY_TEXT,
    }

    // `remote.settings` is a hard dependency: the namespace service is mounted
    // asynchronously, and declaring it here is what makes cordis hold this
    // plugin until it exists, then re-activate it. Without this line the
    // namespace is simply absent and every read fails.
    module.exports = {
      name: 'dev-tools-client',
      inject: ['slots', 'remote', 'remote.settings', 'sessions'],
      apply,
      internals,
    }
    return module.exports
  }
})
