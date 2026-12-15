/**
 * Drive the memo surface in a REAL browser.
 *
 * The unit suites run the bundle against a hand-written DOM, and that fake has
 * now twice been the reason a bug shipped:
 *
 *   - `children.some(...)` passed every test (the fake returned a real Array)
 *     and threw on every keystroke in a browser, where `children` is an
 *     HTMLCollection. A memo holding a list stopped saving entirely.
 *   - `# ` followed by a title produced plain text, because a browser will not
 *     hold a caret inside an empty block element. No fake DOM models that.
 *
 * So this harness mounts the REAL bundle against the REAL React in Chromium,
 * types with the keyboard, and asserts what the surface shows and what the
 * plugin asked to store.
 *
 * Run: npm run test:browser
 */

import { createRequire } from 'node:module'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const work = join(here, '.work')

let checks = 0
let failures = 0

function check(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`  ok   ${name}`); return }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : `\n       ${detail}`}`)
}

/**
 * Where Playwright and React live.
 *
 * Neither is a dependency of this package: they are development tools, and the
 * harness exists to be run on a machine that has them. Set PLAYWRIGHT_DIR and
 * REACT_DIR to override, or leave them to the candidates below.
 */
function firstDir(candidates, marker, what) {
  for (const dir of candidates) {
    if (dir !== undefined && existsSync(join(dir, marker))) return dir
  }
  console.log(`skipped: no ${what} found. Set ${what.toUpperCase()}_DIR to a checkout that has one.`)
  console.log(`         looked in:\n${candidates.filter(Boolean).map((dir) => '           ' + dir).join('\n')}`)
  process.exit(0)
}

const projects = join(homedir(), 'Desktop', 'Project')
const playwrightDir = firstDir([
  process.env.PLAYWRIGHT_DIR,
  ...(existsSync(projects) ? readdirSync(projects).map((name) => join(projects, name, 'node_modules', 'playwright')) : []),
  join(homedir(), 'node_modules', 'playwright'),
], 'package.json', 'playwright')

const reactDir = firstDir([
  process.env.REACT_DIR,
  ...(existsSync(projects) ? readdirSync(projects).map((name) => join(projects, name, 'node_modules')) : []),
  join(homedir(), 'node_modules'),
], 'react/cjs/react.production.js', 'react')

// ── the browser ─────────────────────────────────────────────────────────────
// Playwright's own download may not match the installed build, so an explicit
// executable wins when it is there.

function findChromium() {
  if (process.env.CHROMIUM_PATH !== undefined) return process.env.CHROMIUM_PATH
  const cache = join(homedir(), 'Library', 'Caches', 'ms-playwright')
  if (!existsSync(cache)) return undefined
  for (const entry of readdirSync(cache)) {
    const shell = join(cache, entry, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell')
    if (entry.startsWith('chromium_headless_shell') && existsSync(shell)) return shell
  }
  return undefined
}

// ── build the page ──────────────────────────────────────────────────────────
// React 19 ships CommonJS only, so the modules are concatenated behind a tiny
// require shim. `react-dom` must be the FULL build: the panel portals.

function buildVendor() {
  const files = {
    'react': join(reactDir, 'react/cjs/react.production.js'),
    'scheduler': join(reactDir, 'scheduler/cjs/scheduler.production.js'),
    'react-dom': join(reactDir, 'react-dom/cjs/react-dom.production.js'),
    'react-dom/client': join(reactDir, 'react-dom/cjs/react-dom-client.production.js'),
  }
  const out = ['(function () {', '  var registry = {};', '  var cache = {};',
    '  function define(name, fn) { registry[name] = fn; }',
    '  function req(name) {',
    '    if (cache[name]) return cache[name].exports;',
    '    if (!registry[name]) throw new Error("no module " + name);',
    '    var module = { exports: {} };',
    '    cache[name] = module;',
    '    registry[name](module, module.exports, req);',
    '    return module.exports;',
    '  }']
  for (const [name, path] of Object.entries(files)) {
    if (!existsSync(path)) throw new Error(`missing ${path}; point REACT_DIR at a project with react + react-dom`)
    out.push(`  define(${JSON.stringify(name)}, function (module, exports, require) {`)
    out.push(readFileSync(path, 'utf8'))
    out.push('  });')
  }
  out.push('  window.React = req("react");')
  // The panel portals, so this has to be the full react-dom, not `client`.
  out.push('  window.ReactDOM = req("react-dom");')
  out.push('  window.ReactDOMClient = req("react-dom/client");')
  out.push('})();')
  writeFileSync(join(work, 'vendor.js'), out.join('\n'))
}

mkdirSync(work, { recursive: true })
buildVendor()
copyFileSync(join(here, 'index.html'), join(work, 'index.html'))
const bundle = join(here, '..', '..', 'src', 'client', 'index.js')
copyFileSync(bundle, join(work, 'plugin.js'))

// ── run it ──────────────────────────────────────────────────────────────────

const require = createRequire(join(playwrightDir, 'package.json'))
const { chromium } = require('playwright')
const executablePath = findChromium()
const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })

/**
 * Load the memo with `note`, type the steps into it, and report what happened.
 *
 * Each scenario is a fresh page, so nothing carries over — the same reason the
 * unit suites rebuild the bundle per case.
 */
async function scenario(name, note, steps) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push('console: ' + message.text()) })
  await page.goto(`file://${join(work, 'index.html')}#n=${encodeURIComponent(note)}`)
  await page.waitForSelector('button.devt-btn')
  await page.click('button.devt-btn')
  await page.waitForSelector('.devt-editor')
  await page.click('.devt-editor')
  for (const step of steps) await step(page)
  // The debounce is 900ms; wait past it so the stored value is final.
  await page.waitForTimeout(1200)
  const state = await page.evaluate(() => ({
    html: document.querySelector('.devt-editor').innerHTML,
    editable: document.querySelector('.devt-editor').getAttribute('contenteditable'),
    foot: document.querySelector('.devt-foot').textContent,
    stored: window.__stored.memos['/tmp/proj'],
  }))
  await page.close()
  return Object.assign({ name, errors }, state)
}

const type = (text) => async (page) => { await page.keyboard.type(text) }
const press = (key) => async (page) => { await page.keyboard.press(key) }

console.log('the surface loads')
const opened = await scenario('load', '# 标题\n\n- 一\n- 二', [])
check('the panel renders one editable surface', opened.editable === 'true', JSON.stringify(opened.editable))
check('a stored note is rendered as markup, not source',
  opened.html.includes('<h1>标题</h1>') && opened.html.includes('<li>一</li>'), opened.html)
check('the footer reports the stored note as saved',
  opened.foot.includes('已保存'), JSON.stringify(opened.foot))
check('nothing threw while rendering', opened.errors.length === 0, JSON.stringify(opened.errors))

console.log('\ntyping is saved')
const typed = await scenario('typed', '# 标题\n\n- 一\n- 二', [type(' typed')])
check('the surface takes keyboard input', typed.html.includes('typed'), typed.html)
check('the status reports the save', typed.foot.includes('已保存'), JSON.stringify(typed.foot))
check('the note stores markdown SOURCE, not markup',
  typed.stored === '# 标题\n\n- 一\n- 二 typed', JSON.stringify(typed.stored))
check('nothing threw while typing', typed.errors.length === 0, JSON.stringify(typed.errors))

// The bug the user hit: type, reopen, and the edit is gone. Reopening re-reads
// from the host, so this only passes if the write actually landed.
console.log('\nthe edit survives a reopen')
const reopenPage = await browser.newPage()
await reopenPage.goto(`file://${join(work, 'index.html')}#n=${encodeURIComponent('# 标题\n\n- 一\n- 二')}`)
await reopenPage.waitForSelector('button.devt-btn')
await reopenPage.click('button.devt-btn')
await reopenPage.waitForSelector('.devt-editor')
await reopenPage.click('.devt-editor')
await reopenPage.keyboard.type(' typed')
await reopenPage.waitForTimeout(1200)
await reopenPage.click('button.devt-btn')
await reopenPage.waitForTimeout(300)
await reopenPage.click('button.devt-btn')
await reopenPage.waitForTimeout(400)
const reopened = await reopenPage.evaluate(() => ({
  html: document.querySelector('.devt-editor').innerHTML,
  stored: window.__stored.memos['/tmp/proj'],
}))
await reopenPage.close()
check('reopening shows the edited note', reopened.html.includes('typed'), reopened.html)
check('and the store still holds it', reopened.stored === '# 标题\n\n- 一\n- 二 typed', JSON.stringify(reopened.stored))

// Rules: a prefix becomes structure as it is typed, and the source agrees with
// what is on screen. `---` and `# ` are here because both were reported broken.
console.log('\nblock prefixes become structure')
const divider = await scenario('divider', '', [type('---')])
check('typing --- draws a divider', divider.html.startsWith('<hr>'), divider.html)
check('and stores the divider', divider.stored === '---', JSON.stringify(divider.stored))

const below = await scenario('divider then text', '', [type('---'), type('below')])
check('the caret stays BELOW the divider it just drew',
  below.html === '<hr><p>below</p>' && below.stored === '---\n\nbelow',
  `${below.html} / ${JSON.stringify(below.stored)}`)

const heading = await scenario('heading', '', [type('# Title')])
check('typing # makes a heading and keeps the title inside it',
  heading.html === '<h1>Title</h1>' && heading.stored === '# Title',
  `${heading.html} / ${JSON.stringify(heading.stored)}`)

const list = await scenario('list', '', [type('- item')])
check('typing - makes a list item',
  list.html === '<ul><li>item</li></ul>' && list.stored === '- item',
  `${list.html} / ${JSON.stringify(list.stored)}`)

const numbered = await scenario('ordered', '', [type('1. item')])
check('typing 1. makes an ordered item',
  numbered.html === '<ol><li>item</li></ol>' && numbered.stored === '1. item',
  `${numbered.html} / ${JSON.stringify(numbered.stored)}`)

const quote = await scenario('quote', '', [type('> quoted')])
check('typing > makes a quote',
  quote.html.startsWith('<blockquote>') && quote.stored === '> quoted',
  `${quote.html} / ${JSON.stringify(quote.stored)}`)

// A fence is closed by the line break, so the language can be typed in full
// first. Typing ```js and pressing Enter used to make `js` the code's CONTENT.
const fence = await scenario('fence', '', [type('```js'), press('Enter')])
check('a fence line becomes a code block once the line ends',
  fence.html.startsWith('<pre data-lang="js">'), fence.html)
check('the language is kept as a language, not as code content',
  fence.stored === '```js\n\n```', JSON.stringify(fence.stored))

const nested = await scenario('inside a list', '- a', [type('!')])
check('typing inside a list item still saves',
  nested.stored === '- a!' && nested.foot.includes('已保存'), JSON.stringify(nested.stored))

// Enter and Shift+Enter are the browser's own behaviour, mapped onto the
// markdown model: a new block, and a break inside the current one.
console.log('\nline breaks')
const newBlock = await scenario('enter', 'one', [press('End'), press('Enter'), type('two')])
check('Enter starts a new block', newBlock.stored === 'one\n\ntwo', JSON.stringify(newBlock.stored))

const lineBreak = await scenario('shift+enter', 'one', [press('End'), press('Shift+Enter'), type('two')])
check('Shift+Enter breaks the line inside the block', lineBreak.stored === 'one\ntwo', JSON.stringify(lineBreak.stored))

console.log('\nemptying the note')
const emptied = await scenario('backspace', 'abc', [press('End'), press('Backspace'), press('Backspace'), press('Backspace')])
check('the surface really is empty', emptied.html === '', JSON.stringify(emptied.html))
check('and the stored entry is gone, not a stray newline',
  emptied.stored === undefined, JSON.stringify(emptied.stored))
check('the status settles instead of sticking on 未保存',
  emptied.foot.includes('已保存'), JSON.stringify(emptied.foot))


// ── the failed-turn retry row ───────────────────────────────────────────────
// The row REPLACES a shipped renderer, so it is checked in a real browser: the
// geometry below (the button must sit to the RIGHT of the message, on the same
// line) is the part a stubbed DOM can never answer, and a click has to reach the
// session call for real.

console.log('\nthe failed-turn retry row')

const PROVIDER_ERROR = 'opencode-go-responses API error (400): {"code":"server_error",'
  + '"message":"Upstream request failed: [invalid_request_error] The `reasoning_content` in the thinking'
  + ' mode must be passed back to the API. (request_id: 3ad85883)"}'

/**
 * Mount the row the way the chat mounts it, over a fake session face.
 *
 * `panel` is the surface this plugin was actually loaded with: the component is
 * taken off the plugin's own internals, not re-declared here.
 */
async function mountRetryRow(options = {}) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push('console: ' + message.text()) })
  await page.goto(`file://${join(work, 'index.html')}#n=`)
  await page.waitForSelector('button.devt-btn')
  await page.evaluate((input) => {
    const React = window.React
    const host = document.createElement('div')
    host.id = 'retry-root'
    host.style.cssText = 'position:fixed;left:0;right:0;top:0;padding:16px;background:#fff'
    document.body.appendChild(host)
    window.__sent = []
    const sessions = {
      binding: () => ({
        session: {
          prompt: (content, mode) => {
            window.__sent.push({ content, mode })
            return input.pending ? new Promise(() => {}) : Promise.resolve({ ok: true, value: { accepted: true } })
          },
        },
      }),
    }
    window.__retryRoot = window.ReactDOMClient.createRoot(host)
    window.__retryRoot.render(React.createElement(window.__plugin.internals.TurnErrorRow, {
      node: { kind: 'turn-error', data: { turn: 2, message: input.message, ...(input.code === undefined ? {} : { code: input.code }) } },
      sessionId: 'session-1',
      sessions,
      useChat: input.latest === false
        ? (selector) => selector({ timeline: { turnOrder: [1, 2, 3] } })
        : (selector) => selector({ timeline: { turnOrder: [1, 2] } }),
      useSession: (selector) => selector({ running: input.running === true }),
    }))
  }, { message: PROVIDER_ERROR, ...options })
  await page.waitForTimeout(250)
  return { page, errors }
}

const idleRow = await mountRetryRow()
const idleGeom = await idleRow.page.evaluate(() => {
  const row = document.querySelector('.devt-errrow')
  const message = document.querySelector('.devt-errmsg')
  const button = document.querySelector('.devt-retry')
  const box = (element) => {
    if (element === null) return null
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
  }
  return { row: box(row), message: box(message), button: box(button), text: row === null ? '' : row.textContent }
})
check('the row renders in the transcript', idleGeom.row !== null && idleGeom.row.height > 0, JSON.stringify(idleGeom.row))
check('it still shows the failure title and the provider message',
  idleGeom.text.includes('本轮运行失败') && idleGeom.text.includes('reasoning_content'), idleGeom.text.slice(0, 120))
check('the retry button is on the same line as the message',
  idleGeom.button !== null && idleGeom.message !== null
  && idleGeom.button.top < idleGeom.message.bottom && idleGeom.button.bottom > idleGeom.message.top,
  JSON.stringify({ message: idleGeom.message, button: idleGeom.button }))
check('and to the RIGHT of the message',
  idleGeom.button !== null && idleGeom.message !== null && idleGeom.button.left >= idleGeom.message.right,
  JSON.stringify({ messageRight: idleGeom.message?.right, buttonLeft: idleGeom.button?.left }))
check('it does not push the row wider than the transcript column',
  idleGeom.row !== null && idleGeom.button !== null && idleGeom.button.right <= idleGeom.row.right, JSON.stringify(idleGeom))

await idleRow.page.click('.devt-retry')
await idleRow.page.waitForTimeout(200)
const sent = await idleRow.page.evaluate(() => window.__sent)
check('a click sends the continuation through the session',
  sent.length === 1 && sent[0].content?.[0]?.text === '继续' && sent[0].mode === 'queue',
  JSON.stringify(sent))
check('nothing threw while rendering or sending', idleRow.errors.length === 0, JSON.stringify(idleRow.errors))
await idleRow.page.close()

// Gate: an old failure must not offer a button that continues the conversation
// from wherever it has moved on to.
const oldRow = await mountRetryRow({ latest: false })
const oldButton = await oldRow.page.$('.devt-retry')
check('an old failure renders no button', oldButton === null, String(oldButton))
await oldRow.page.close()

const runningRow = await mountRetryRow({ running: true })
const runningButton = await runningRow.page.$('.devt-retry')
check('a running turn renders no button', runningButton === null, String(runningButton))
await runningRow.page.close()

// While the host is answering, the row must look busy and not accept a second
// send (a double-click must not start two turns).
const pendingRow = await mountRetryRow({ pending: true })
await pendingRow.page.click('.devt-retry')
await pendingRow.page.waitForTimeout(150)
const pendingState = await pendingRow.page.evaluate(() => {
  const button = document.querySelector('.devt-retry')
  return { label: button === null ? null : button.textContent, disabled: button === null ? null : button.disabled, sent: window.__sent.length }
})
check('while sending it reports 重试中… and disables itself',
  pendingState.label === '重试中…' && pendingState.disabled === true, JSON.stringify(pendingState))
await pendingRow.page.click('.devt-retry', { force: true }).catch(() => {})
await pendingRow.page.waitForTimeout(150)
check('and a second click sends nothing', (await pendingRow.page.evaluate(() => window.__sent.length)) === 1,
  String(await pendingRow.page.evaluate(() => window.__sent.length)))
await pendingRow.page.close()

const all = await browser.newPage()
const sharedErrors = []
all.on('pageerror', (error) => sharedErrors.push(error.message))
await all.close()
await browser.close()

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
