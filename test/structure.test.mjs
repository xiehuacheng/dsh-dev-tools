/**
 * Structural test for the client bundle, executed without a browser.
 *
 * The bundle is a plain script that registers one factory with
 * `window.__ModuleLoader__`, so it can be evaluated here against stub
 * `react` / `react-dom` / DOM surfaces. That lets this test drive the same path
 * the browser drives — `apply(ctx)` → slot registrations → render → click — and
 * then walk the element tree the entries build.
 *
 * The React stub keeps hook slots across renders (no reconciliation, but state
 * set by a handler is visible to the next render), which is what makes a
 * realistic click-then-observe assertion possible. A parse check cannot see any
 * of this: it cannot see which slots were claimed, whether the dev gate gates,
 * or whether a stale host is reported in the panel's own words instead of
 * failing with the settings service's.
 *
 * Run: node test/structure.test.mjs
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'src', 'client', 'index.js'), 'utf8')

let failures = 0
let checks = 0

function check(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`  ok   ${name}`); return }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : `\n       ${detail}`}`)
}

// ── stub React ──────────────────────────────────────────────────────────────
// Hook slots persist for the duration of one component instance, and effects
// run on every render. Enough for "click, render again, inspect".

// Hook slots are per COMPONENT, as React's are. A single global cursor would
// shift every slot the moment a component that renders conditionally (the
// panel) appears, which silently breaks any state the test just set.
let hookStore = new Map()
let activeHooks = null

function resetHooks() {
  hookStore = new Map()
  activeHooks = null
}

/** Invoke one component against its own hook slots. */
function withComponent(fn, props) {
  let entry = hookStore.get(fn)
  if (entry === undefined) {
    entry = { slots: [], cursor: 0 }
    hookStore.set(fn, entry)
  }
  entry.cursor = 0
  const previous = activeHooks
  activeHooks = entry
  try {
    return fn(props)
  } finally {
    activeHooks = previous
  }
}

/** The next slot index for the component currently rendering. */
function nextSlot() {
  const index = activeHooks.cursor
  activeHooks.cursor += 1
  return index
}

/**
 * Run one effect, but only when its dependencies changed.
 *
 * Cleanups are not modelled: nothing in these tests unmounts a component, and a
 * stale cleanup would be worse than none.
 */
function runEffect(effect, deps) {
  const index = nextSlot()
  const slots = activeHooks.slots
  const previous = slots[index]
  const first = previous === undefined
  const changed = first || deps === undefined || deps.length !== previous.length
    || deps.some((value, at) => !Object.is(value, previous[at]))
  if (deps !== undefined) slots[index] = deps.slice()
  if (changed) effect()
}

function createElement(type, props, ...children) {
  const flat = children.flat().filter((child) => child !== null && child !== undefined && child !== false)
  // Children belong on `props.children`, as in React: a component that renders
  // `props.children` (the Panel) would otherwise receive nothing, and the
  // harness would report an empty panel that the browser renders fine.
  return { type, props: Object.assign({}, props, { children: flat }), children: flat }
}

const React = {
  createElement,
  Fragment: Symbol('Fragment'),
  useState(initial) {
    const index = nextSlot()
    const slots = activeHooks.slots
    if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
    return [slots[index], (next) => {
      slots[index] = typeof next === 'function' ? next(slots[index]) : next
    }]
  },
  // Dependencies are honoured, as React honours them. A stub that re-ran every
  // effect on every render would re-run the memo's per-open reset while the
  // author is typing, which is the opposite of what that effect is for.
  useEffect(effect, deps) { runEffect(effect, deps) },
  useLayoutEffect(effect, deps) { runEffect(effect, deps) },
  useRef(initial) {
    const index = nextSlot()
    const slots = activeHooks.slots
    if (!(index in slots)) slots[index] = { current: initial }
    return slots[index]
  },
  useCallback(fn) { nextSlot(); return fn },
  useMemo(fn) { nextSlot(); return fn() },
  memo: (component) => component,
}

const ReactDOM = { createPortal: (node) => node }

// ── bundle loading ──────────────────────────────────────────────────────────

const documentStub = {
  head: { appendChild: () => {} },
  body: {},
  createElement: () => ({ setAttribute() {}, style: {}, textContent: '' }),
  querySelector: () => null,
  addEventListener() {},
  removeEventListener() {},
  activeElement: null,
}

/** Evaluate the bundle fresh and apply the plugin against a stub namespace. */
let loadSeq = 0
function loadBundle(namespaceValue, options = {}) {
  loadSeq += 1
  let captured = null
  const windowStub = {
    __ModuleLoader__: { load: (registration) => { captured = registration } },
    innerHeight: 800,
    innerWidth: 1200,
    addEventListener() {},
    removeEventListener() {},
  }
  new Function('window', 'document', 'navigator', source)(windowStub, documentStub, { clipboard: null })
  if (captured === null) throw new Error('bundle did not call window.__ModuleLoader__.load')

  // Every module the bundle asks for. The memo renders its own markdown now, so
  // the two React packages are the whole list — and this records that, rather
  // than trusting a comment about it.
  const required = []
  const plugin = captured.factory((specifier) => {
    required.push(specifier)
    if (specifier === 'react') return React
    if (specifier === 'react-dom') return ReactDOM
    throw new Error(`unexpected require(${specifier})`)
  })

  const registrations = []
  const injectedSlots = []

  // The product's own occupant of the failed-turn cell. A keyed cell renders its
  // LOWEST priority and THROWS when a second registration claims the same one —
  // so this synthetic occupant is what makes "priority: -1" a tested property
  // rather than a comment: register at 0 and the plugin gets the same error a
  // real composition would give it.
  const shipped = [{ name: 'conversation.chat.node', key: 'turn-error', priority: 0 }]
  const slots = {
    register(options, component) {
      const priority = options.priority ?? 0
      const clash = shipped.find((occupant) => occupant.name === options.name
        && (options.key === undefined ? occupant.id === options.id : occupant.key === options.key)
        && (occupant.priority ?? 0) === priority)
      if (clash !== undefined) {
        throw new Error(`keyed slot "${options.name}" already has an entry for key "${options.key}"`
          + ` at priority ${priority} — register at a different priority to shadow it (lowest renders)`)
      }
      registrations.push({ options, component })
      return () => {}
    },
    inject(key, callback) { injectedSlots.push(key); callback() },
  }
  // Every write the tool performs, in order: the memo's storage contract is
  // "markdown source at a path", and only the call itself can prove that.
  const writes = []
  const settings = {
    describe: async () => ({
      ok: true,
      value: {
        writable: true,
        namespaces: namespaceValue === null ? [] : [{ ns: 'dev-tools', value: namespaceValue, revision: 1 }],
      },
    }),
    update: async (ns, patch) => { writes.push({ kind: 'update', ns, patch }); return { ok: true, value: {} } },
    mutate: async (ns, ops) => { writes.push({ kind: 'mutate', ns, ops }); return { ok: true, value: {} } },
  }
  // The client session face the retry button sends through. A test that is
  // about the button supplies one; everything else leaves it absent, which is
  // also the shape of a composition that has not mounted the sessions service.
  const sessionPrompts = []
  // Every send is recorded BEFORE the case's own reply, so a test about "it must
  // not send twice" can still see how many sends happened.
  const session = options.session === undefined
    ? undefined
    : Object.assign({}, options.session, {
      prompt: (content, mode) => {
        sessionPrompts.push({ content, mode })
        return typeof options.session.prompt === 'function'
          ? options.session.prompt(content, mode)
          : Promise.resolve({ ok: true, value: { accepted: true } })
      },
    })
  const forks = []
  let forkCalls = 0
  const sessions = session === undefined
    ? undefined
    : {
      binding: (id) => (id === SESSION ? { session: Object.assign({ command: async () => ({ ok: true, value: { matched: true } }) }, session) } : undefined),
      fork: async (options) => {
        forks.push(options)
        forkCalls += 1
        // Unique per LOAD: the pending-draft map is module-level inside one
        // bundle evaluation, so a reused id would let one harness's draft drain
        // into another harness's row.
        return `${SESSION}-${loadSeq}-branch-${forkCalls}`
      },
    }

  const effects = []
  const ctx = {
    get: (name) => (name === 'slots' ? slots : (name === 'sessions' ? sessions : undefined)),
    effect: (fn, label) => { effects.push(label); fn() },
    remote: { settings },
    sessions,
  }
  ctx['remote.settings'] = settings
  plugin.apply(ctx)
  return { plugin, registrations, injectedSlots, effects, writes, required, sessionPrompts, forks, sessions }
}

function find(registrations, slotName, id) {
  return registrations.find((entry) => entry.options.name === slotName && entry.options.id === id)
}

/**
 * A DOM-ish shim for one host element.
 *
 * The panel measures its trigger with `getBoundingClientRect()` and stores it
 * through a ref, and this harness renders descriptors rather than real nodes —
 * so refs have to be filled in by hand or the panel stays unmeasured and
 * returns null.
 *
 * A ref keeps ONE node across renders, exactly as a real DOM node does. That
 * matters for the memo's editable surface, which React deliberately does NOT
 * render children into: if every pass handed back a blank element, the note
 * would look empty the moment the test settled and the surface's own contents
 * could never be inspected.
 */
function domShim(element) {
  const ref = element.props.ref
  const held = (ref !== null && typeof ref === 'object') ? ref.current : null
  const node = (held !== null && held.__shim === true) ? held : { __shim: true }
  return Object.assign(node, {
    getBoundingClientRect: () => ({ left: 100, top: 500, width: 200, height: 40 }),
    contains: () => false,
    focus() {},
    select() {},
    remove() {},
    setAttribute() {},
    appendChild() {},
    querySelector: () => null,
  }, element.props)
}

/** Give every host element carrying a ref a resolved `ref.current`. */
function assignRefs(node) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) { node.forEach(assignRefs); return }
  if (typeof node === 'string') return
  if (typeof node.type === 'function') { assignRefs(withComponent(node.type, node.props)); return }
  if (node.type === React.Fragment) { assignRefs(node.children); return }
  const ref = node.props.ref
  if (ref !== undefined && ref !== null && typeof ref === 'object') ref.current = domShim(node)
  assignRefs(node.children)
}

/** Reduce to the first host element, invoking components and unwrapping fragments. */
function firstHost(element) {
  let node = element
  let guard = 0
  while (node !== null && node !== undefined && guard < 20) {
    guard += 1
    if (typeof node.type === 'function') { node = withComponent(node.type, node.props); continue }
    if (node.type === React.Fragment) { node = node.children[0]; continue }
    return node
  }
  return node
}

/** Every string in a rendered tree, resolving components and fragments. */
function textsOf(node, out = []) {
  if (node === null || node === undefined) return out
  if (typeof node === 'string') { out.push(node); return out }
  if (Array.isArray(node)) { node.forEach((child) => textsOf(child, out)); return out }
  if (typeof node.type === 'function') { textsOf(withComponent(node.type, node.props), out); return out }
  if (node.type === React.Fragment) { textsOf(node.children, out); return out }
  ;(node.children || []).forEach((child) => textsOf(child, out))
  return out
}

/** First host element matching a predicate, resolving components and fragments. */
function findHost(node, predicate) {
  if (node === null || node === undefined) return undefined
  if (Array.isArray(node)) {
    for (const child of node) { const hit = findHost(child, predicate); if (hit !== undefined) return hit }
    return undefined
  }
  if (typeof node === 'string') return undefined
  if (typeof node.type === 'function') return findHost(withComponent(node.type, node.props), predicate)
  if (node.type === React.Fragment) return findHost(node.children, predicate)
  if (predicate(node)) return node
  return findHost(node.children, predicate)
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

const SESSION = 'session-1'
const sessionsState = { byId: { [SESSION]: { projectionValues: { agentPreset: 'dev' }, cwd: '/tmp/project' } } }
const devSessions = (selector) => selector(sessionsState)
const otherSessions = (selector) => selector({ byId: { [SESSION]: { projectionValues: { agentPreset: 'standard' } } } })
const emptySessions = (selector) => selector({ byId: {} })
const useInput = (selector) => selector({ draft: 'hello' })

// ── registration contract ───────────────────────────────────────────────────

console.log('registration')
const base = loadBundle({ prompts: [], memos: {} })

check('namespace service is a hard dependency',
  Array.isArray(base.plugin.inject) && base.plugin.inject.includes('slots') && base.plugin.inject.includes('remote.settings'),
  `inject = ${JSON.stringify(base.plugin.inject)}`)
check('only the composer rows and the chat-node row are injected into',
  base.injectedSlots.every((key) => key === 'conversation.input.left'
    || key === 'conversation.input.right'
    || key === 'conversation.chat.node'),
  JSON.stringify(base.injectedSlots))
check('the composer chain is NOT claimed',
  base.registrations.every((entry) => entry.options.name !== 'conversation.composer'))
check('exactly three entries are registered', base.registrations.length === 3,
  JSON.stringify(base.registrations.map((entry) => `${entry.options.name}#${entry.options.id ?? entry.options.key}`)))

// The failed-turn row replaces a SHIPPED renderer, so its seat is load-bearing:
// a keyed cell renders its lowest priority and THROWS on an equal one, which
// would take the prompts and memo tools down with it at boot.
const retryEntry = base.registrations.find((entry) => entry.options.name === 'conversation.chat.node')
check('the retry row is registered for the turn-error kind',
  retryEntry !== undefined && retryEntry.options.key === 'turn-error',
  JSON.stringify(retryEntry?.options))
check('it shadows the shipped row from a LOWER priority (an equal one throws)',
  retryEntry !== undefined && retryEntry.options.priority === -1,
  JSON.stringify(retryEntry?.options?.priority))
check('the sessions service is a declared dependency of the retry path',
  Array.isArray(base.plugin.inject) && base.plugin.inject.includes('sessions'),
  JSON.stringify(base.plugin.inject))

check('the retry row is registered for the turn-error kind',
  retryEntry !== undefined && retryEntry.options.key === 'turn-error',
  JSON.stringify(retryEntry?.options))
check('it shadows the shipped row from a LOWER priority (an equal one throws)',
  retryEntry !== undefined && retryEntry.options.priority === -1,
  JSON.stringify(retryEntry?.options?.priority))
check('the sessions service is a declared dependency of the retry path',
  Array.isArray(base.plugin.inject) && base.plugin.inject.includes('sessions'),
  JSON.stringify(base.plugin.inject))

const promptsEntry = find(base.registrations, 'conversation.input.left', 'dev-tools-prompts')
const memoEntry = find(base.registrations, 'conversation.input.right', 'dev-tools-memo')
check('prompts entry registered into input.left', promptsEntry !== undefined)
check('memo entry registered into input.right', memoEntry !== undefined)

// ── the dev gate ────────────────────────────────────────────────────────────

console.log('\ndev gate')
check('prompts render inside a dev session',
  promptsEntry.component({ sessionId: SESSION, useSessions: devSessions, useInput, inputActions: {} }) !== null)
check('prompts render nothing outside dev mode',
  promptsEntry.component({ sessionId: SESSION, useSessions: otherSessions, useInput, inputActions: {} }) === null)
check('the memo renders inside a dev session',
  memoEntry.component({ sessionId: SESSION, useSessions: devSessions }) !== null)
check('the memo renders nothing outside dev mode',
  memoEntry.component({ sessionId: SESSION, useSessions: otherSessions }) === null)
check('a session with no recorded preset stays hidden',
  memoEntry.component({ sessionId: SESSION, useSessions: emptySessions }) === null)

// ── panels ──────────────────────────────────────────────────────────────────

const MEMO_PROPS = {
  sessionId: SESSION,
  useSessions: devSessions,
  useInput,
  inputActions: { setDraft() {}, submit() {} },
}

/**
 * Render repeatedly until the panel settles.
 *
 * The panel measures its anchor in an effect and only then renders, so it needs
 * a further pass to appear — the same two-pass behaviour React gives a
 * component that sets state from an effect. A few passes stand in for React's
 * scheduler; no trigger click happens here.
 */
async function settle(entry, passes = 4) {
  let tree = entry.component(MEMO_PROPS)
  for (let pass = 0; pass < passes; pass += 1) {
    assignRefs(tree)
    await tick()
    tree = entry.component(MEMO_PROPS)
  }
  assignRefs(tree)
  return tree
}

/** Open the memo panel once, the way a click does, and let it settle. */
async function openMemo(entry) {
  const first = entry.component(MEMO_PROPS)
  assignRefs(first)
  firstHost(first).props.onClick()
  return settle(entry)
}

const isEditor = (node) => node.props.className === 'devt-editor'

/**
 * Open the memo and hand back the LIVE surface node alongside the tree.
 *
 * The surface is filled from an effect, not from React's children, so it has to
 * be observed the way a browser would: the node the effect writes to is the one
 * `assignRefs` created on the pass before, and `editor` below is that node. The
 * final render is what lets the effect run against it.
 */
async function openMemoSurface(entry) {
  const tree = await openMemo(entry)
  const element = findHost(tree, isEditor)
  const editor = element === undefined ? null : element.props.ref.current
  entry.component(MEMO_PROPS)
  return { tree, element, editor }
}

console.log('\nthe memo surface')
resetHooks()
const healthy = await openMemoSurface(memoEntry)
check('a current host renders one editable surface',
  healthy.element !== undefined && healthy.element.props.contentEditable === 'true',
  JSON.stringify(healthy.element?.props?.contentEditable))
// The whole point of the surface: React must never re-render its children, or
// the caret would jump to the start of the note on the echo of every keystroke.
check('the surface is uncontrolled: React renders no children into it',
  healthy.element !== undefined && healthy.element.children.length === 0,
  JSON.stringify(healthy.element?.children))
check('an empty note carries its hint on the surface itself',
  typeof healthy.element?.props?.['data-placeholder'] === 'string'
  && healthy.element.props['data-placeholder'].length > 0,
  JSON.stringify(healthy.element?.props?.['data-placeholder']))
check('a current host shows no stale-host note',
  textsOf(healthy.tree).every((text) => typeof text !== 'string' || text.includes('宿主插件仍是旧版本') === false))
check('the bundle asks for nothing but React',
  healthy.tree !== undefined
  && base.required.slice().sort().join() === 'react,react-dom',
  JSON.stringify(base.required))

// A process booted before `memos` existed reports the old value shape. The memo
// must say so in its own words: the write the service would reject arrives as
// "Config field ... is not volatile", which reads as a bug in this client.
console.log('\nmemo against a stale host')
const stale = loadBundle({ prompts: [] })
const staleMemoEntry = find(stale.registrations, 'conversation.input.right', 'dev-tools-memo')
resetHooks()
const staleSurface = await openMemoSurface(staleMemoEntry)
const staleTexts = textsOf(staleSurface.tree)
const staleArea = staleSurface.element
check('a stale host is reported in the panel',
  staleTexts.some((text) => typeof text === 'string' && text.includes('重启 DSH')),
  JSON.stringify(staleTexts.filter((text) => typeof text === 'string' && text.length > 24)))
check('a stale host refuses the edit instead of collecting doomed text',
  staleArea !== undefined && staleArea.props.contentEditable === 'false',
  JSON.stringify(staleArea?.props?.contentEditable))
check('a stale host shows no empty-note hint over a note it cannot save',
  staleArea !== undefined && staleArea.props['data-placeholder'] === '',
  JSON.stringify(staleArea?.props?.['data-placeholder']))

// The prompts tool shares the namespace but not this problem: it must keep working.
const stalePromptsEntry = find(stale.registrations, 'conversation.input.left', 'dev-tools-prompts')
const stalePromptsTree = firstHost(stalePromptsEntry.component({ sessionId: SESSION, useSessions: devSessions, useInput, inputActions: {} }))
check('the prompts entry still renders against a stale host',
  stalePromptsTree !== undefined && stalePromptsTree.type === 'button')

// ── one surface, rendered in place ──────────────────────────────────────────
// The note is stored as markdown SOURCE and shown as markup in the very box the
// author types in. There is no second view: a rendered pane behind a toggle is
// what this replaced.

console.log('\nthe note renders in place')
const NOTE = '# 标题\n\n- 一\n- 二'
const withNote = loadBundle({ prompts: [], memos: { '/tmp/project': NOTE } })
const noteMemo = find(withNote.registrations, 'conversation.input.right', 'dev-tools-memo')
resetHooks()
const note = await openMemoSurface(noteMemo)
const noteHtml = String(note.editor?.innerHTML)
check('the stored source is rendered into the editing surface',
  noteHtml.includes('<h1>标题</h1>') && noteHtml.includes('<ul><li>一</li><li>二</li></ul>'), noteHtml)
check('the raw markdown is not left on screen as text',
  noteHtml.includes('# 标题') === false && noteHtml.includes('- 一') === false, noteHtml)
check('there is no mode toggle left in the panel',
  findHost(note.tree, (node) => node.type === 'button' && node.props['aria-pressed'] !== undefined) === undefined,
  JSON.stringify(textsOf(note.tree).filter((text) => typeof text === 'string')))
check('the empty-note hint is gone once there is a note',
  note.element !== undefined && noteHtml !== '', noteHtml)

// ── what a keystroke stores ─────────────────────────────────────────────────

console.log('\ntyping stores markdown source')
// The browser's own post-keystroke DOM, standing in for whatever markup the
// author produced: what matters is what the tool writes, not how it got there.
const paragraph = {
  nodeType: 1,
  tagName: 'P',
  children: [],
  childNodes: [{ nodeType: 3, textContent: 'hi' }],
  getAttribute: () => null,
}
note.editor.childNodes = [paragraph]
note.editor.innerHTML = 'MARKUP-BUILT-BY-THE-BROWSER'
note.element.props.onInput({ currentTarget: note.editor })
// `setText` re-renders the tool and the store echoes the draft back. The surface
// must leave the DOM alone through both — adopting it would move the caret
// mid-sentence. The traversal helper is what invokes the component again, the
// same way React's own re-render does.
assignRefs(note.tree)
check('the echo of the author\'s own typing does not rewrite the surface',
  note.editor.innerHTML === 'MARKUP-BUILT-BY-THE-BROWSER', String(note.editor.innerHTML))

note.element.props.onBlur()
await tick()
const memoWrite = withNote.writes.filter((write) => write.kind === 'mutate').pop()
check('the keystroke is stored as markdown source, not as markup',
  memoWrite !== undefined && memoWrite.ops[0].value === 'hi',
  JSON.stringify(memoWrite?.ops))
check('the note is stored at this project\'s own path',
  memoWrite !== undefined && JSON.stringify(memoWrite.ops[0].path) === '["memos","/tmp/project"]',
  JSON.stringify(memoWrite?.ops?.[0]?.path))
check('the namespace written to is this plugin\'s own',
  memoWrite !== undefined && memoWrite.ns === 'dev-tools', JSON.stringify(memoWrite?.ns))

// ── the failed-turn row ─────────────────────────────────────────────────────
// A failed turn is the one moment where the user has to leave the transcript to
// recover. The row is REPLACED rather than decorated (a keyed slot has one
// occupant per kind), so these assertions are about parity with the shipped row
// as much as about the button.

console.log('\nthe failed-turn row')

const PROVIDER_ERROR = 'opencode-go-responses API error (400): {"code":"server_error",'
  + '"message":"Upstream request failed: [invalid_request_error] The `reasoning_content` in the thinking'
  + ' mode must be passed back to the API. (request_id: 3ad85883)"}'

const isRetryButton = (node) => node.type === 'button' && node.props.className === 'devt-retry'
const isCodeChip = (node) => node.props.className === 'devt-errcode'
const rowText = (tree) => textsOf(tree).filter((text) => typeof text === 'string').join('')

/**
 * One bundle mounted as the chat would mount it.
 *
 * `render()` is called repeatedly against the SAME bundle so hook slots persist
 * across a click — the row owns its own sending state, and re-rendering it with
 * fresh hooks would throw that state away.
 */
function rowHarness(options = {}) {
  const loaded = loadBundle({ prompts: [], memos: {} }, { session: options.session })
  const entry = loaded.registrations.find((candidate) => candidate.options.name === 'conversation.chat.node')
  if (entry === undefined) throw new Error('the retry row was not registered')
  resetHooks()
  const render = (overrides = {}) => entry.component({
    node: {
      kind: 'turn-error',
      data: Object.assign({ turn: 4, step: 1, message: PROVIDER_ERROR }, overrides.data),
    },
    sessionId: SESSION,
    sessions: overrides.sessions === undefined ? loaded.sessions : overrides.sessions,
    // `null` means "this composition supplies no such hook" — distinct from
    // "use the default selector", which is what `undefined` means here.
    useChat: overrides.useChat === null
      ? undefined
      : (overrides.useChat === undefined
        ? (selector) => selector({ timeline: { turnOrder: [3, 4] } })
        : overrides.useChat),
    useSession: overrides.useSession === null
      ? undefined
      : (overrides.useSession === undefined
        ? (selector) => selector({ running: false })
        : overrides.useSession),
  })
  return { loaded, entry, render }
}

const retrying = rowHarness({ session: {} })
let tree = retrying.render()
check('the row still says 本轮运行失败', rowText(tree).includes('本轮运行失败'), rowText(tree))
check('the row still shows the provider\'s own message',
  rowText(tree).includes('reasoning_content') && rowText(tree).includes('server_error'), rowText(tree))
check('the row still carries the shipped status role',
  firstHost(tree).props.role === 'status', JSON.stringify(firstHost(tree).props.role))
check('a failed turn offers a retry button', findHost(tree, isRetryButton) !== undefined)
check('the button is labelled 重试',
  findHost(tree, isRetryButton) !== undefined && textsOf(findHost(tree, isRetryButton)).includes('重试'))
check('the finished-turn code chip is not shown for a codeless failure',
  findHost(tree, isCodeChip) === undefined, JSON.stringify(textsOf(tree)))

// The click is the feature: it must send exactly what a person would type.
console.log('\nthe retry click')
findHost(tree, isRetryButton).props.onClick()
await tick()
check('clicking sends one prompt', retrying.loaded.sessionPrompts.length === 1,
  JSON.stringify(retrying.loaded.sessionPrompts))
check('the prompt is the continuation itself, as one text block',
  retrying.loaded.sessionPrompts[0] !== undefined
  && retrying.loaded.sessionPrompts[0].content.length === 1
  && retrying.loaded.sessionPrompts[0].content[0].type === 'text'
  && retrying.loaded.sessionPrompts[0].content[0].text === '继续',
  JSON.stringify(retrying.loaded.sessionPrompts[0]?.content))
check('it is queued, exactly like a typed message',
  retrying.loaded.sessionPrompts[0] !== undefined && retrying.loaded.sessionPrompts[0].mode === 'queue',
  JSON.stringify(retrying.loaded.sessionPrompts[0]?.mode))

// While the host has not answered, the row must show that it is working and
// refuse a second send — otherwise an impatient double-click starts two turns.
const pending = rowHarness({ session: { prompt: () => new Promise(() => {}) } })
const pendingTree = pending.render()
findHost(pendingTree, isRetryButton).props.onClick()
await tick()
const busyTree = pending.render()
const busyButton = findHost(busyTree, isRetryButton)
check('while sending, the button says 重试中…', textsOf(busyButton).includes('重试中…'), JSON.stringify(textsOf(busyButton)))
check('and is disabled', busyButton.props.disabled === true, JSON.stringify(busyButton.props.disabled))
busyButton.props.onClick()
await tick()
check('and a second click while sending sends nothing', pending.loaded.sessionPrompts.length === 1,
  JSON.stringify(pending.loaded.sessionPrompts.length))

// Gating: a button that cannot work is worse than no button.
console.log('\nwhen the button is NOT offered')
check('an old failure from an earlier turn offers no button',
  findHost(rowHarness().render({
    useChat: (selector) => selector({ timeline: { turnOrder: [3, 4, 5] } }),
  }), isRetryButton) === undefined)
check('a running turn offers no button (the send would queue behind it)',
  findHost(rowHarness().render({
    useSession: (selector) => selector({ running: true }),
  }), isRetryButton) === undefined)
check('a signed-out failure offers no button — continuing cannot work',
  findHost(rowHarness().render({ data: { code: 'ACCOUNT_SIGNED_OUT' } }), isRetryButton) === undefined)
check('an auth failure offers no button either',
  findHost(rowHarness().render({ data: { code: 'AUTH' } }), isRetryButton) === undefined)
check('an unknown chat shape still renders the row and permits the button',
  findHost(rowHarness().render({ useChat: null }), isRetryButton) !== undefined)

// Parity: the product renames the title for a turn its own process stopped, and
// hides the code that says nothing there. A replacement that loses either is a
// downgrade of the very row it replaces.
console.log('\nparity with the shipped row')
const interrupted = rowHarness().render({ data: { code: 'INTERRUPTED', message: 'boom' } })
check('an interrupted turn is titled 任务已停止', rowText(interrupted).includes('任务已停止'), rowText(interrupted))
check('and hides the code chip that says nothing useful', findHost(interrupted, isCodeChip) === undefined)
const quota = rowHarness().render({ data: { code: 'QUOTA' } })
check('a coded failure shows its code chip', findHost(quota, isCodeChip) !== undefined, JSON.stringify(textsOf(quota)))
check('and the shipped friendly text for that code', rowText(quota).includes('额度已用尽'), rowText(quota))

// A retry the host refuses must SAY so in the row instead of looking inert.
console.log('\nwhen the retry is refused')
const refusing = rowHarness({ session: { prompt: async () => ({ ok: false, error: { message: 'session is closed' } }) } })
const refusedTree = refusing.render()
findHost(refusedTree, isRetryButton).props.onClick()
await tick()
check('a refused retry reports why, inside the row',
  rowText(refusing.render()).includes('session is closed'), rowText(refusing.render()))

// A composition without the sessions service must lose the action, not crash.
console.log('\nwithout the sessions service')
const bare = rowHarness()
const bareTree = bare.render({ sessions: undefined })
check('the row still renders', firstHost(bareTree).props.role === 'status')
findHost(bareTree, isRetryButton).props.onClick()
await tick()
check('and says the session is unavailable instead of doing nothing',
  rowText(bare.render({ sessions: undefined })).includes('当前会话不可用'), rowText(bare.render({ sessions: undefined })))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
