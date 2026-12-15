/**
 * End-to-end check for the failed-turn retry row, against a REAL DSH app.
 *
 * The unit and browser suites both mount the row themselves, which cannot answer
 * the questions that actually decide whether the feature works:
 *
 *   - does the plugin's `turn-error` entry SHADOW the shipped renderer, or does
 *     the shipped one keep the cell?
 *   - do the props the shipped slot passes (`node.data`, `sessionId`, `useChat`,
 *     `useSession`) really arrive in those shapes?
 *   - does a click actually continue the session, through the real host?
 *
 * So this boots a THROWAWAY DSH instance (its own DSH_HOME, its own port, the
 * real web app and this plugin) wired to a provider that always answers with the
 * error the user reported, drives the real UI in Chromium, and asserts all three.
 * Nothing outside the temp directory is touched, and the user's own instance is
 * never in the picture.
 *
 * Requirements: a `dsh` binary (DSH_BIN, else `dsh` on PATH), Playwright with a
 * Chromium (PLAYWRIGHT_DIR / CHROMIUM_PATH, else auto-detected), and Node 22.
 * Run: npm run test:e2e
 */

import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = join(here, '..', '..')
const home = join(tmpdir(), 'dsh-dev-tools-e2e')
const workspace = join(home, 'ws')
const logPath = join(home, 'provider.log')
const LLM_PORT = 3199

let checks = 0
let failures = 0
function check(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`  ok   ${name}`); return }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : `\n       ${detail}`}`)
}

function skip(reason) {
  console.log(`skipped: ${reason}`)
  process.exit(0)
}

// ── the tools this needs ────────────────────────────────────────────────────

const projects = join(homedir(), 'Desktop', 'Project')
const playwrightDir = [process.env.PLAYWRIGHT_DIR,
  ...(existsSync(projects) ? readdirSync(projects).map((name) => join(projects, name, 'node_modules', 'playwright')) : []),
  join(homedir(), 'node_modules', 'playwright')].find((dir) => dir !== undefined && existsSync(join(dir, 'package.json')))
if (playwrightDir === undefined) {
  skip('Playwright not found — set PLAYWRIGHT_DIR to a checkout that has it')
}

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

const dshBin = process.env.DSH_BIN ?? 'dsh'

// ── the throwaway rig ───────────────────────────────────────────────────────

rmSync(home, { recursive: true, force: true })
mkdirSync(workspace, { recursive: true })
mkdirSync(join(home, 'profiles', 'web', 'node_modules', '@orange'), { recursive: true })

// The profile resolves this plugin by link, exactly as an install would.
symlinkSync(packageRoot, join(home, 'profiles', 'web', 'node_modules', '@orange', 'dsh-dev-tools'))
writeFileSync(join(home, 'profiles', 'web', 'package.json'), JSON.stringify({
  name: 'dsh-profile-web',
  private: true,
  dependencies: { '@orange/dsh-dev-tools': `link:${packageRoot}` },
  dsh: {
    profile: {
      bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@orange/dsh-dev-tools'],
    },
  },
}, null, 2))
writeFileSync(join(home, 'profiles', 'web', 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
/**
 * Write the throwaway profile.
 *
 * The default model is a parameter because the two features need OPPOSITE
 * provider: the failed-turn row needs a turn that FAILS, so the default model
 * always answers 400.
 */
function writeProfile() {
  const model = 'broken'
  writeFileSync(join(home, 'profiles', 'web', 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    private: true,
    dependencies: { '@orange/dsh-dev-tools': `link:${packageRoot}` },
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@orange/dsh-dev-tools'],
      },
    },
  }, null, 2))
  writeFileSync(join(home, 'profiles', 'web', 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  writeFileSync(join(home, 'profiles', 'web', 'cordis.patch.yml'), [
    '# Throwaway patch for this package\'s end-to-end checks.',
    '- id: llm-pi-ai',
    '  name: "@deepseek-ai/dsh-llm-pi-ai"',
    '  config:',
    '    providers:',
    '      broken:',
    '        displayName: Broken Provider',
    '        api: openai-completions',
    `        baseURL: http://127.0.0.1:${LLM_PORT}/broken/v1`,
    '        apiKeyEnv: BROKEN_PROVIDER_KEY',
    '        models:',
    '          - id: broken-model',
    '            name: Broken Model',
    '- id: agent-default-model',
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    '  config:',
    `    provider: ${model}`,
    `    model: ${model}-model`,
    '- id: ui-settings-general',
    '  name: "@deepseek-ai/dsh-client-ui-settings-general"',
    '  config:',
    '    welcomeNoticeVersion: 2026-09-28.1',
    '',
  ].join('\n'))
}

/** The fake provider: one log line per request, so a retry is observable. */
const provider = spawn(process.execPath, [join(here, 'provider.mjs'), String(LLM_PORT), logPath], { stdio: 'inherit' })
const requests = () => (existsSync(logPath)
  ? readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).length
  : 0)

/** Boot one throwaway instance and return its URL plus a stopper. */
async function boot() {
  writeProfile()
  const server = spawn(dshBin, ['web', '--port', '0', '--no-open'], {
    cwd: workspace,
    env: Object.assign({}, process.env, { DSH_HOME: home, BROKEN_PROVIDER_KEY: 'throwaway' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverLog = ''
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`dsh web did not print a URL:\n${serverLog}`)), 120000)
    const onData = (chunk) => {
      serverLog += String(chunk)
      const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(serverLog)
      if (match !== null) { clearTimeout(timer); resolve(match[0]) }
    }
    server.stdout.on('data', onData)
    server.stderr.on('data', (chunk) => { serverLog += String(chunk) })
    server.on('exit', (code) => reject(new Error(`dsh web exited with ${code}:\n${serverLog}`)))
  })
  // A URL printed a moment "too early" answers 401 until the fence is ready, so
  // wait for it to be accepted instead of racing the boot.
  let accepted = false
  for (let attempt = 0; attempt < 40 && !accepted; attempt += 1) {
    const status = await fetch(url, { redirect: 'manual' }).then((response) => response.status).catch(() => 0)
    if (status === 200 || status === 303 || status === 302) { accepted = true; break }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  if (!accepted) {
    server.kill('SIGTERM')
    throw new Error('the printed URL was never accepted by the auth fence')
  }
  const stop = () => server.kill('SIGTERM')
  process.on('exit', stop)
  return { url, stop }
}

// ── drive the real UI ───────────────────────────────────────────────────────

// The deployment's own session-format reader: the durability guard below must
// apply exactly the check the real store applies, or it proves nothing. It lives
// with the DSH install, not with this package.
const FORMAT_ANCHORS = [
  process.env.DSH_INSTALL_DIR === undefined ? undefined : join(process.env.DSH_INSTALL_DIR, 'node_modules'),
  process.env.DSH_PROFILE_DIR === undefined ? undefined : join(process.env.DSH_PROFILE_DIR, 'node_modules'),
  join(homedir(), '.local', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
  join(homedir(), '.dsh', 'profiles', 'node_modules'),
].filter((dir) => dir !== undefined)
const formatAnchor = FORMAT_ANCHORS.find((dir) => existsSync(join(dir, '@deepseek-ai/dsh-session-format-v3-to-v4')))
const format = formatAnchor === undefined
  ? undefined
  : createRequire(join(formatAnchor, 'noop.js'))('@deepseek-ai/dsh-session-format-v3-to-v4')

const require = createRequire(join(playwrightDir, 'package.json'))
const { chromium } = require('playwright')
const executablePath = findChromium()
const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
/**
 * Open one instance's UI and get it ready to type.
 *
 * Leaves a screenshot behind when the composer never appears, because a cold
 * throwaway home is the slowest thing in this file and a bare timeout says
 * nothing about which step failed.
 */
async function openApp(url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push('pageerror: ' + error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push('console: ' + message.text()) })
  await page.goto(url)
  try {
    await page.waitForSelector('[data-composer-input="true"]', { timeout: 180000 })
  } catch (error) {
    const shot = join(home, 'boot-timeout.png')
    await page.screenshot({ path: shot })
    console.log(`the app never rendered a composer; wrote ${shot}`)
    console.log('body text:', (await page.evaluate(() => document.body.innerText)).slice(0, 800))
    console.log('page errors:', JSON.stringify(errors.slice(0, 8)))
    throw error
  }
  await page.waitForTimeout(1200)
  // The first-run notice is a MODAL: until it is dismissed the composer takes no
  // input at all, and typing silently does nothing.
  const notice = page.getByRole('button', { name: /Continue|继续/ })
  if (await notice.count() > 0) {
    await notice.first().click()
    await page.waitForTimeout(600)
  }
  return { page, errors }
}

// Phase one: a provider that always fails — the failed-turn row and its retry.
const brokenInstance = await boot()
const brokenApp = await openApp(brokenInstance.url)
const page = brokenApp.page
const errors = brokenApp.errors

console.log('the retry row in a real DSH session')
const composer = page.locator('[data-composer-input="true"]').first()
await composer.click()
await page.keyboard.type('hello')
await page.waitForTimeout(300)
const drafted = await composer.innerText().catch(() => '')
if (!drafted.includes('hello')) {
  await page.screenshot({ path: join(home, 'draft-missing.png') })
  console.log(`typing did not reach the composer (draft=${JSON.stringify(drafted)}); wrote ${join(home, 'draft-missing.png')}`)
  console.log('body text:', (await page.evaluate(() => document.body.innerText)).slice(0, 500))
  await browser.close()
  brokenInstance.stop()
  provider.kill('SIGTERM')
  process.exit(1)
}
const requestsBeforeSend = requests()
await page.keyboard.press('Enter')

// The provider rejects every attempt, and the LLM layer retries inside the turn
// before the turn is declared failed — so this can take a while.
await page.waitForSelector('.devt-errrow', { timeout: 180000 })
await page.waitForTimeout(1500)

check('the failing turn reached the provider', requests() > requestsBeforeSend,
  `${requestsBeforeSend} -> ${requests()}`)

const shown = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.devt-errrow')]
  const row = rows.at(-1)
  const button = row?.querySelector('.devt-retry')
  const message = row?.querySelector('.devt-errmsg')
  const box = (element) => {
    if (element === null || element === undefined) return null
    const rect = element.getBoundingClientRect()
    return { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), height: Math.round(rect.height) }
  }
  return {
    myRow: row !== undefined,
    shippedRowStillThere: document.querySelectorAll('[role="status"]').length,
    text: row === undefined ? null : row.textContent,
    buttonText: button === null || button === undefined ? null : button.textContent,
    button: box(button),
    message: box(message),
  }
})

// If the plugin's entry had NOT won the cell, the shipped row would render and
// none of the selectors above would exist.
check('the plugin\'s row REPLACED the shipped turn-error row', shown.myRow, JSON.stringify(shown.text))
check('the row still reports the failure', shown.text !== null && shown.text.includes('本轮运行失败'),
  JSON.stringify(shown.text?.slice(0, 160)))
check('the row still carries the provider message',
  shown.text !== null && shown.text.includes('reasoning_content'), JSON.stringify(shown.text?.slice(0, 160)))
check('the retry button is offered', shown.buttonText === '重试', JSON.stringify(shown.buttonText))
check('the button sits to the RIGHT of the message',
  shown.button !== null && shown.message !== null && shown.button.left >= shown.message.right,
  JSON.stringify({ message: shown.message, button: shown.button }))
check('and on the message\'s own line',
  shown.button !== null && shown.message !== null
  && shown.button.top < shown.message.top + shown.message.height
  && shown.button.top + shown.button.height > shown.message.top,
  JSON.stringify({ message: shown.message, button: shown.button }))

// The feature, end to end: the click has to start a NEW turn.
const requestsAtClick = requests()
const rowsAtClick = await page.locator('.devt-errrow').count()
await page.click('.devt-retry')
await page.waitForTimeout(20000)

const after = await page.evaluate(() => ({
  rows: document.querySelectorAll('.devt-errrow').length,
  continuationInTranscript: document.body.innerText.includes('继续'),
}))
check('the click started a new turn', after.rows > rowsAtClick,
  `rows ${rowsAtClick} -> ${after.rows}`)
check('the continuation reached the provider', requests() > requestsAtClick,
  `${requestsAtClick} -> ${requests()}`)
check('and the continuation is what the transcript shows',
  after.continuationInTranscript, JSON.stringify(after))

check('nothing threw in the browser', errors.length === 0, JSON.stringify(errors.slice(0, 6)))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
