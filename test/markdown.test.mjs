/**
 * The memo's markdown core.
 *
 * `markdownToHtml` and `nodesToMarkdown` are two halves of one promise: what the
 * author types is what the store keeps. That promise can only be checked against
 * a DOM that PARSES — entities decoded, tag names uppercased, attributes read
 * back — because the second half reads nodes, not the string the first half
 * produced. Asserting on the HTML alone would prove nothing about the return
 * trip, which is where a draft silently changes under the author.
 *
 * So this file carries the smallest DOM that can be honest about it, and the
 * suite is mostly round trips: source → surface → source.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'src', 'client', 'index.js'), 'utf8')

let checks = 0
let failures = 0

function check(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`  ok   ${name}`); return }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : `\n       ${detail}`}`)
}

// ── the smallest honest DOM ─────────────────────────────────────────────────

const VOID_TAGS = new Set(['br', 'hr', 'img'])
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

/** Decode what `esc()` encoded, the way a browser's parser does. */
function decode(text) {
  return text.replace(/&(#?\w+);/g, (match, name) => {
    if (name.charAt(0) === '#') {
      const code = Number(name.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : match
  })
}

const document = {
  activeElement: null,
  createElement(tag) { return makeElement(tag) },
  createRange() {
    const range = {
      startContainer: null,
      selectNodeContents(node) { range.startContainer = node },
      collapse() {},
    }
    return range
  },
}

function makeText(data) {
  return { nodeType: 3, data: data, textContent: data, parentNode: null, ownerDocument: document }
}

/**
 * An array-LIKE collection, the way a browser hands one back.
 *
 * `childNodes` is a NodeList and `children` an HTMLCollection: indexable and
 * `length`-ed, with no Array methods at all. Returning a real Array here would
 * make this harness MORE convenient than a browser — and that is how
 * `children.some(...)` passed every test and then threw on every keystroke in
 * the real thing, where a memo holding a list stopped saving.
 */
function collection(items) {
  const list = {
    length: items.length,
    item: (at) => (at >= 0 && at < items.length ? items[at] : null),
  }
  for (let at = 0; at < items.length; at += 1) list[at] = items[at]
  return list
}

function makeElement(tag) {
  // The real children, kept as a plain array internally. Everything the product
  // can see is a view of it.
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    nodes: [],
    attributes: {},
    parentNode: null,
    ownerDocument: document,
    get childNodes() { return collection(node.nodes) },
    get children() { return collection(node.nodes.filter((child) => child.nodeType === 1)) },
    get textContent() { return node.nodes.map((child) => child.textContent).join('') },
    set textContent(value) {
      node.nodes = []
      if (String(value) !== '') node.appendChild(makeText(String(value)))
    },
    get innerHTML() { return node.nodes.map(serialize).join('') },
    set innerHTML(html) { node.nodes = []; parseInto(node, String(html)) },
    get nextSibling() {
      const siblings = node.parentNode === null ? [] : node.parentNode.nodes
      const at = siblings.indexOf(node)
      return at < 0 ? null : (siblings[at + 1] || null)
    },
    get previousSibling() {
      const siblings = node.parentNode === null ? [] : node.parentNode.nodes
      const at = siblings.indexOf(node)
      return at <= 0 ? null : (siblings[at - 1] || null)
    },
    removeChild(child) {
      const at = node.nodes.indexOf(child)
      if (at < 0) throw new Error('removeChild: not a child of this node')
      child.parentNode = null
      node.nodes.splice(at, 1)
      return child
    },
    appendChild(child) { child.parentNode = node; node.nodes.push(child); return child },
    insertBefore(child, before) {
      const at = node.nodes.indexOf(before)
      if (at < 0) throw new Error('insertBefore: not a child of this node')
      child.parentNode = node
      node.nodes.splice(at, 0, child)
      return child
    },
    replaceChild(next, previous) {
      const at = node.nodes.indexOf(previous)
      if (at < 0) throw new Error('replaceChild: not a child of this node')
      next.parentNode = node
      previous.parentNode = null
      node.nodes[at] = next
      return previous
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attributes, name) ? node.attributes[name] : null
    },
    setAttribute(name, value) { node.attributes[name] = String(value) },
    focus() { document.activeElement = node },
    querySelector() { return null },
  }
  return node
}

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g
const ATTRIBUTE = /([a-zA-Z-]+)\s*=\s*"([^"]*)"/g

function parseInto(root, html) {
  const stack = [root]
  let at = 0
  TAG.lastIndex = 0
  let match = TAG.exec(html)
  while (match !== null) {
    const text = html.slice(at, match.index)
    if (text !== '') stack[stack.length - 1].appendChild(makeText(decode(text)))
    const closing = match[1] === '/'
    const tag = match[2].toLowerCase()
    if (closing) {
      if (stack.length > 1) stack.pop()
    } else {
      const element = makeElement(tag)
      ATTRIBUTE.lastIndex = 0
      let attribute = ATTRIBUTE.exec(match[3])
      while (attribute !== null) {
        element.setAttribute(attribute[1], decode(attribute[2]))
        attribute = ATTRIBUTE.exec(match[3])
      }
      stack[stack.length - 1].appendChild(element)
      if (!VOID_TAGS.has(tag) && match[4] !== '/') stack.push(element)
    }
    at = match.index + match[0].length
    match = TAG.exec(html)
  }
  const tail = html.slice(at)
  if (tail !== '') stack[stack.length - 1].appendChild(makeText(decode(tail)))
}

/**
 * Node → HTML, the way `innerHTML` reads it back.
 *
 * Text is RE-ESCAPED, because that is what a browser hands back: a source
 * containing `<script>` becomes a text node, and reading the element's HTML
 * returns `&lt;script&gt;`. A serializer that echoed the text raw would make the
 * safety checks below pass for the wrong reason.
 */
function serialize(node) {
  if (node.nodeType === 3) {
    return node.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  const attributes = Object.keys(node.attributes)
    .map((name) => ` ${name}="${String(node.attributes[name]).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
    .join('')
  const open = '<' + node.tagName.toLowerCase() + attributes + '>'
  if (VOID_TAGS.has(node.tagName.toLowerCase())) return open
  return open + node.nodes.map(serialize).join('') + '</' + node.tagName.toLowerCase() + '>'
}

// ── the caret ───────────────────────────────────────────────────────────────

const selection = {
  rangeCount: 0,
  caret: null,
  getRangeAt: () => selection.live,
  removeAllRanges() { selection.rangeCount = 0 },
  addRange(range) { selection.live = range; selection.caret = range.startContainer; selection.rangeCount = 1 },
}
const window = {
  getSelection: () => selection,
  __ModuleLoader__: { load: (registration) => { window.registration = registration } },
}

// ── loading the bundle ──────────────────────────────────────────────────────

new Function('window', 'document', 'navigator', source)(window, document, {})
const registration = window.registration
if (registration === undefined) throw new Error('bundle did not call window.__ModuleLoader__.load')

// Nothing renders here: this suite is about the two functions that convert
// between the source and the surface, not about the component that hosts them.
const React = { createElement: () => ({}), Fragment: Symbol('Fragment') }
const plugin = registration.factory((specifier) => {
  if (specifier === 'react') return React
  if (specifier === 'react-dom') return { createPortal: (node) => node }
  throw new Error(`unexpected require(${specifier})`)
})

const markdownToHtml = plugin.internals.markdownToHtml
const nodesToMarkdown = plugin.internals.nodesToMarkdown
const applyInputRules = plugin.internals.applyInputRules

/** Markdown → the surface → markdown: the trip a draft makes through the memo. */
function roundTrip(markdown) {
  const root = document.createElement('div')
  root.innerHTML = markdownToHtml(markdown)
  return nodesToMarkdown(root)
}

/** The surface alone, for the cases that are about what is on screen. */
function surface(markdown) {
  const root = document.createElement('div')
  root.innerHTML = markdownToHtml(markdown)
  return root
}

/** What the serializer makes of a hand-built DOM. */
function sourceOf(build) {
  const root = document.createElement('div')
  build(root)
  return nodesToMarkdown(root)
}

function same(name, input, expected) {
  const actual = roundTrip(input)
  check(name, actual === expected, `expected ${JSON.stringify(expected)}\n       actual   ${JSON.stringify(actual)}`)
}

// ── blocks ──────────────────────────────────────────────────────────────────

console.log('blocks')
same('a paragraph survives', 'hello', 'hello')
same('two paragraphs keep their blank line', 'one\n\ntwo', 'one\n\ntwo')
same('headings keep their level', '# one\n\n###### six', '# one\n\n###### six')
same('a hard break stays a break inside its paragraph', 'one\ntwo', 'one\ntwo')
same('a bullet list stays a list', '- one\n- two', '- one\n- two')
same('a multi-line item stays one item', '- first\n  second', '- first\n  second')
same('an ordered list is renumbered from one', '1. one\n1. two', '1. one\n2. two')
same('a multi-line ordered item keeps its continuation', '1. first\n  second', '1. first\n  second')
same('a thematic break survives', '---', '---')
same('a quote keeps its marker on every line', '> one\n> two', '> one\n> two')
same('a fenced block keeps its language', '```js\nconst a = 1\n```', '```js\nconst a = 1\n```')
same('a fenced block without a language survives', '```\nplain\n```', '```\nplain\n```')
same('a fenced block keeps markdown-looking code literal', '```\n# not a heading\n- not a list\n```',
  '```\n# not a heading\n- not a list\n```')
same('a whole document survives as one piece',
  '# Title\n\nSome **bold** text.\n\n- one\n- two\n\n> quoted\n\n```js\nx\n```\n\n---\n\nlast',
  '# Title\n\nSome **bold** text.\n\n- one\n- two\n\n> quoted\n\n```js\nx\n```\n\n---\n\nlast')

// ── inline ──────────────────────────────────────────────────────────────────

console.log('\ninline')
same('bold survives', 'a **b** c', 'a **b** c')
same('italic survives', 'a *b* c', 'a *b* c')
same('strike survives', 'a ~~b~~ c', 'a ~~b~~ c')
same('a code span survives', 'run `npm test` now', 'run `npm test` now')
same('markdown inside a code span stays literal', 'use `*not italic*` here', 'use `*not italic*` here')
same('a link survives', 'see [the docs](https://example.com/a)',
  'see [the docs](https://example.com/a)')
same('an image survives', '![alt text](https://example.com/a.png)',
  '![alt text](https://example.com/a.png)')
same('inline markup inside a heading survives', '## a **b** c', '## a **b** c')
same('inline markup inside a list item survives', '- a **b**', '- a **b**')
// `esc` is the only reason any of this is safe to keep as text, and the return
// trip only works if the parser's decode matches it.
same('the characters that could open markup survive as text',
  'a & b < c > d " e \' f', 'a & b < c > d " e \' f')
same('an ampersand entity written by hand is not double-decoded', 'AT&T & &amp;', 'AT&T & &amp;')

// ── what the browser leaves behind ──────────────────────────────────────────
// Deleting a note's text does not leave an empty surface: the browser keeps its
// empty block, and a note that holds only a newline would never look — or read
// back — as empty again.

console.log('\nwhat the browser leaves behind')

/** The block the browser keeps when a note's last character is deleted. */
function emptiedBlock() {
  const block = makeElement('div')
  block.appendChild(makeElement('br'))
  return block
}

const emptied = sourceOf((root) => { root.appendChild(emptiedBlock()) })
check('an emptied surface serializes to nothing, not to a newline',
  emptied === '', JSON.stringify(emptied))

const spaced = sourceOf((root) => { root.appendChild(makeText('   ')) })
check('and so does a surface holding only spaces', spaced === '', JSON.stringify(spaced))

const kept = sourceOf((root) => {
  const first = makeElement('div')
  first.appendChild(makeText('kept'))
  root.appendChild(first)
  root.appendChild(emptiedBlock())
})
check('a note that still has text is kept, and the empty block dropped',
  kept === 'kept', JSON.stringify(kept))

// ── what must never become live ─────────────────────────────────────────────

console.log('\nsafety')
const scripted = surface('# <script>alert(1)</script>')
check('a script tag in the source becomes text, not a node',
  scripted.innerHTML.includes('<script') === false
  && scripted.innerHTML === '<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>',
  scripted.innerHTML)
same('and it survives as the text the author typed', '# <script>alert(1)</script>',
  '# <script>alert(1)</script>')

const tagged = surface('<img src=x onerror=alert(1)>')
check('raw html in a paragraph is escaped', tagged.innerHTML.includes('<img') === false, tagged.innerHTML)
same('and it comes back as text', '<img src=x onerror=alert(1)>', '<img src=x onerror=alert(1)>')

const jsLink = surface('[click](javascript:alert(1))')
check('a javascript: link is never made live',
  jsLink.innerHTML.includes('<a') === false && jsLink.innerHTML.includes('javascript:alert(1)'),
  jsLink.innerHTML)
same('and it survives as text', '[click](javascript:alert(1))', '[click](javascript:alert(1))')

const dataImage = surface('![x](data:text/html;base64,PHNjcmlwdD4=)')
check('a data: image is never made live', dataImage.innerHTML.includes('<img') === false, dataImage.innerHTML)

const safeLink = surface('[ok](https://example.com)')
check('a https link IS made live', safeLink.innerHTML === '<p><a href="https://example.com">ok</a></p>',
  safeLink.innerHTML)

// ── input rules ─────────────────────────────────────────────────────────────
// Reading and writing markdown is not what makes the box feel like an editor:
// these are what turn a prefix into structure as it is typed.

console.log('\ninput rules')

/**
 * Type `text` into a fresh paragraph and let the rules run.
 *
 * `source` is what the surface now serializes to — the thing that decides what
 * the note comes back as, and therefore the only proof that a rule left the
 * screen and the store saying the same thing.
 */
function typed(text) {
  const root = document.createElement('div')
  root.appendChild(makeElement('p'))
  root.childNodes[0].textContent = text
  selection.removeAllRanges()
  const range = document.createRange()
  range.selectNodeContents(root.childNodes[0])
  selection.live = range
  selection.rangeCount = 1
  selection.caret = null
  const fired = applyInputRules(root)
  return { root, fired, caret: selection.caret, html: root.innerHTML, source: nodesToMarkdown(root) }
}

const heading = typed('# Title')
check('"# " becomes a heading', heading.fired && heading.html === '<h1>Title</h1>', heading.html)
check('and the marker is consumed, not kept', heading.html.includes('#') === false, heading.html)

const bullet = typed('- item')
check('"- " becomes a list item', bullet.fired && bullet.html === '<ul><li>item</li></ul>', bullet.html)
check('the caret lands inside the new item',
  bullet.caret !== null && bullet.caret.tagName === 'LI', JSON.stringify(bullet.caret?.tagName))

const numbered = typed('1. item')
check('"1. " becomes an ordered list', numbered.fired && numbered.html === '<ol><li>item</li></ol>', numbered.html)

const quote = typed('> quoted')
check('"> " becomes a quote', quote.fired && quote.html === '<blockquote><p>quoted</p></blockquote>', quote.html)

// ── fences are closed by the line break ─────────────────────────────────────
// A fence's info string is only knowable when the line ends. Firing on the third
// backtick made the language the block's CONTENT (`<code>js</code>`); firing on
// `j` left the `s` behind. So the rule runs on the line break, when the caret is
// already in the fresh empty block below the fence line.

/** A finished fence line ```` ```js ```` with the caret in the block below it. */
function fenceLine(language) {
  const root = document.createElement('div')
  const line = makeElement('p')
  line.textContent = '```' + language
  root.appendChild(line)
  const below = makeElement('p')
  root.appendChild(below)
  const range = document.createRange()
  range.selectNodeContents(below)
  selection.live = range
  selection.rangeCount = 1
  selection.caret = null
  const fired = applyInputRules(root)
  return { fired, html: root.innerHTML, caret: selection.caret, source: nodesToMarkdown(root) }
}

const fence = fenceLine('js')
check('a fence line becomes a code block when the line ends',
  fence.fired && fence.html === '<pre data-lang="js"><code><br></code></pre>', fence.html)
check('the language is kept as a language, not left as code content',
  fence.source === '```js\n\n```', JSON.stringify(fence.source))
check('the caret moves into the code',
  fence.caret !== null && fence.caret.tagName === 'CODE', JSON.stringify(fence.caret?.tagName))

const tildeFence = fenceLine('py')
check('a tilde fence works too, language and all',
  tildeFence.html === '<pre data-lang="py"><code><br></code></pre>', tildeFence.html)

check('a fence with no language is still a code block',
  fenceLine('').html === '<pre><code><br></code></pre>', fenceLine('').html)

// The rule must not fire on a fence line the author already left behind while
// typing below it: that would eat the paragraph they are in.
const typingBelow = (() => {
  const root = document.createElement('div')
  const line = makeElement('p')
  line.textContent = '```js'
  root.appendChild(line)
  const after = makeElement('p')
  after.textContent = 'already typing here'
  root.appendChild(after)
  const range = document.createRange()
  range.selectNodeContents(after)
  selection.live = range
  selection.rangeCount = 1
  return applyInputRules(root)
})()
check('a fence line does not eat the paragraph the author is typing in',
  typingBelow === false)

// Typing a fence into an empty note does not convert mid-word — the line has not
// ended yet. It becomes a fence on the next parse, so nothing is lost.
const midWord = typed('```j')
check('a half-typed fence is left alone until the line ends',
  midWord.fired === false && midWord.html === '<p>```j</p>', midWord.html)

// A divider has no inside to put a caret in, so the rule has to open a
// paragraph after it — otherwise the next word is typed above the line the
// author just drew.
const divider = typed('---')
check('"---" becomes a divider', divider.fired && divider.html === '<hr><p><br></p>', divider.html)
check('and the caret lands after it, ready to keep typing',
  divider.caret !== null && divider.caret.tagName === 'P', JSON.stringify(divider.caret?.tagName))

check('"***" is a divider too', typed('***').html === '<hr><p><br></p>', typed('***').html)
check('"___" is a divider too', typed('___').html === '<hr><p><br></p>', typed('___').html)
// Tried before the list rule on purpose: without that order this is a list item
// whose text is "- -".
check('"- - -" is a divider, not a list item',
  typed('- - -').html === '<hr><p><br></p>', typed('- - -').html)
// The loop the author actually cares about: the screen shows a divider AND the
// note stores one, so reopening it renders the same thing instead of collapsing
// back to three dashes of text.
check('and the source it leaves behind is the divider itself',
  divider.source === '---', JSON.stringify(divider.source))
check('so it renders as a divider again on the way back',
  roundTrip(divider.source) === '---', JSON.stringify(roundTrip(divider.source)))

// The pattern is anchored at both ends, so a divider only fires on a block that
// is nothing but a divider — never on a line inside a paragraph.
const inlineDivider = typed('a\n---')
check('a divider marker inside a paragraph does nothing',
  inlineDivider.fired === false && inlineDivider.html === '<p>a\n---</p>', inlineDivider.html)
const longParagraph = typed('text ---')
check('and neither does one at the end of a line of text',
  longParagraph.fired === false, longParagraph.html)

const bare = typed('- ')
check('an empty marker still opens the block', bare.fired && bare.html === '<ul><li><br></li></ul>', bare.html)

// The FIRST line of an empty editable area is a bare text node, not a
// paragraph: nothing has wrapped it yet. That is the one block an author cannot
// reach any other way, so the rules have to see it too.
const firstLine = (() => {
  const root = document.createElement('div')
  const line = makeText('- item')
  root.appendChild(line)
  const range = document.createRange()
  range.selectNodeContents(line)
  selection.live = range
  selection.rangeCount = 1
  selection.caret = null
  return { fired: applyInputRules(root), html: root.innerHTML }
})()
check('a rule fires on the first line of an empty note',
  firstLine.fired && firstLine.html === '<ul><li>item</li></ul>', firstLine.html)

const midText = typed('a - b')
check('a marker that is not at the start of the block does nothing',
  midText.fired === false && midText.html === '<p>a - b</p>', midText.html)

const inList = (() => {
  const root = document.createElement('div')
  root.innerHTML = '<ul><li></li></ul>'
  const item = root.childNodes[0].childNodes[0]
  item.appendChild(makeText('- item'))
  const range = document.createRange()
  range.selectNodeContents(item)
  selection.live = range
  selection.rangeCount = 1
  return { fired: applyInputRules(root), html: root.innerHTML }
})()
check('a rule never rewrites a block that is already structured',
  inList.fired === false && inList.html === '<ul><li>- item</li></ul>', inList.html)

// ── the placeholder a caret needs ───────────────────────────────────────────
// A browser will not hold a caret inside an empty block element. Without the
// placeholder, `# ` followed by a title typed the title OUTSIDE the heading —
// real-browser behaviour, found by driving Chromium.

console.log('\nthe caret placeholder')
const emptyHeading = typed('# ')
check('an empty heading gets a placeholder the caret can live in',
  emptyHeading.fired && emptyHeading.html === '<h1><br></h1>', emptyHeading.html)
check('and the placeholder never reaches the source',
  emptyHeading.source === '', JSON.stringify(emptyHeading.source))

const emptyQuote = typed('> ')
check('an empty quote gets one too',
  emptyQuote.fired && emptyQuote.html === '<blockquote><p><br></p></blockquote>', emptyQuote.html)
check('and its source is clean as well',
  emptyQuote.source === '', JSON.stringify(emptyQuote.source))

check('a block with text does NOT get a placeholder',
  typed('# Title').html === '<h1>Title</h1>', typed('# Title').html)

// ── what counts as an empty surface ─────────────────────────────────────────
// The component clears its surface when it holds nothing, so that the hint comes
// back and "empty" means empty. Getting the test wrong DELETES the block the
// author just opened, which is how `# ` once produced plain text.

console.log('\nwhat counts as an empty surface')
const isEmptySurface = plugin.internals.isEmptySurface

/** What the invocation of isEmptySurface should say about a hand-built DOM. */
function emptySurfaceOf(html) {
  const root = document.createElement('div')
  root.innerHTML = html
  return isEmptySurface(root)
}

check('a lone break is empty', emptySurfaceOf('<p><br></p>') === true, 'p+br')
check('an empty paragraph is empty', emptySurfaceOf('<p></p>') === true, 'p')
check('the browser\'s empty div is empty', emptySurfaceOf('<div><br></div>') === true, 'div+br')
check('a space is empty', emptySurfaceOf('<p> </p>') === true, 'p + space')
check('a text node of spaces is empty', sourceOf((root) => root.appendChild(makeText('   '))) === '')
check('an empty HEADING is not empty — the author just made it',
  emptySurfaceOf('<h1><br></h1>') === false, 'h1+br')
check('an empty LIST is not empty either',
  emptySurfaceOf('<ul><li><br></li></ul>') === false, 'ul+li+br')
check('an empty QUOTE is not empty either',
  emptySurfaceOf('<blockquote><p><br></p></blockquote>') === false, 'blockquote+p+br')
check('nor is a divider with its paragraph',
  emptySurfaceOf('<hr><p><br></p>') === false, 'hr+p+br')
check('text is never empty', emptySurfaceOf('<h1>Title</h1>') === false, 'h1 text')

// ── trailing breaks ─────────────────────────────────────────────────────────
// A block's trailing break is either the placeholder above or a break the author
// cannot see; either way it is not source. One in the MIDDLE is a hard break and
// must survive.

console.log('\ntrailing breaks')
check('a trailing break inside a block is dropped',
  sourceOf((root) => { root.innerHTML = '<p>a<br></p>' }) === 'a',
  JSON.stringify(sourceOf((root) => { root.innerHTML = '<p>a<br></p>' })))
check('a break in the middle is kept',
  sourceOf((root) => { root.innerHTML = '<p>a<br>b</p>' }) === 'a\nb',
  JSON.stringify(sourceOf((root) => { root.innerHTML = '<p>a<br>b</p>' })))
check('a break the author typed inside a list item is kept',
  sourceOf((root) => { root.innerHTML = '<ul><li>a<br>b</li></ul>' }) === '- a\n  b',
  JSON.stringify(sourceOf((root) => { root.innerHTML = '<ul><li>a<br>b</li></ul>' })))

const noCaret = (() => {
  const root = document.createElement('div')
  root.appendChild(makeElement('p'))
  root.childNodes[0].textContent = '# Title'
  selection.removeAllRanges()
  return applyInputRules(root)
})()
check('with no selection at all the rules stay out of the way', noCaret === false)

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
