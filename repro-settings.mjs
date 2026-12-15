/**
 * Run the LIVE dsh-settings service against the plugin's REAL Config schema.
 *
 * The service is a cordis Service, so this boots a real cordis root, provides a
 * mocked `configEditor`, mounts the service exactly as the profile does, and
 * then drives the same two calls the browser drives:
 *
 *   update('dev-tools', { prompts })                     — the prompt library
 *   mutate('dev-tools', [{ op:'set', path:['memos',cwd] }]) — one project's memo
 *
 * This exists because reading the volatility predicate was not enough: it
 * returns true for the memo path in isolation, so the failure has to come from
 * how the live service feeds it. Reproducing the real stack is the only way to
 * see it without a browser.
 *
 * Run: node repro-settings.mjs
 */

import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * The service must be the very instance the deployment runs, or this proves
 * nothing. Candidates are tried in the order a profile resolves bundles.
 */
const CANDIDATES = [
  process.env.DSH_INSTALL_DIR === undefined ? undefined : join(process.env.DSH_INSTALL_DIR, 'node_modules'),
  process.env.DSH_PROFILE_DIR === undefined ? undefined : join(process.env.DSH_PROFILE_DIR, 'node_modules'),
  join(homedir(), '.local', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
  join(homedir(), '.dsh', 'profiles', 'node_modules'),
].filter((dir) => dir !== undefined)
const anchor = CANDIDATES.find((dir) => existsSync(`${dir}/@deepseek-ai/dsh-settings/lib/index.js`))
if (anchor === undefined) throw new Error('no dsh installation found; check CANDIDATES')
const require = createRequire(`${anchor}/`)
const { Context } = await import(require.resolve('@deepseek-ai/cordis'))
const SettingsForms = (await import(require.resolve('@deepseek-ai/dsh-settings'))).default
import z from '@deepseek-ai/schemastery'
import { Config as CurrentConfig } from './src/index.js'

const promptSchema = z.object({
  id: z.string().required(),
  title: z.string().default(''),
  body: z.string().required(),
})
const PreviousConfig = z.object({
  prompts: z.array(promptSchema).default([]).volatile(),
  memo: z.string().default('').volatile(),
})

const SCHEMA = process.env.SCHEMA === 'previous' ? PreviousConfig : CurrentConfig
const NS = 'dev-tools'
const cwd = process.cwd()

// The profile patch's stored section for this row, as it is on disk today.
let stored = {
  memos: {},
  prompts: [{ id: 'p1', title: '开发', body: 'hello' }],
}

const writes = []
const entry = {
  options: { id: NS, config: stored },
  fiber: {
    state: 2,
    runtime: { Config: SCHEMA, name: '@orange/dsh-dev-tools' },
    config: stored,
    ctx: { get: () => undefined },
    uid: 1,
  },
}

const configEditor = {
  documentPath: '/tmp/fake-cordis.patch.yml',
  entries: () => [entry],
  configuration: () => [{ entry, inherited: {}, override: stored }],
  edit: async (target, change) => {
    const next = change(stored, {})
    writes.push(next)
    stored = next
    entry.fiber.config = next
    entry.options.config = next
    return next
  },
}

const ctx = new Context()
// The service declares inject: ['configEditor', 'profileContext'] and its
// constructor awaits the Loader, so all three surfaces must exist before it
// activates.
ctx.provide('configEditor', configEditor)
ctx.provide('profileContext', { home: '/tmp/fake-dsh-home' })
ctx.provide('loader', { await: async () => {} })
ctx.plugin(SettingsForms)

await new Promise((resolve) => setTimeout(resolve, 50))

const settings = ctx.get('settings')
if (settings === undefined) throw new Error('the settings service did not mount')

console.log('describe() namespaces :', settings.describe({ redactSecrets: true }).map((row) => row.ns))
const row = settings.describe({ redactSecrets: true }).find((candidate) => candidate.ns === NS)
console.log('form schema dict keys :', Object.keys(row.schema.dict ?? {}))
console.log('value                 :', JSON.stringify(row.value))
console.log()

async function attempt(label, run) {
  try {
    await run()
    console.log(`  ok    ${label}`)
  } catch (error) {
    console.log(`  FAIL  ${label}\n        ${error.message}`)
  }
}

console.log('calls')
await attempt('update() with the prompt list', () => settings.update(NS, { prompts: stored.prompts }, undefined))
await attempt('mutate() one project memo', () => settings.mutate(NS, [{ op: 'set', path: ['memos', cwd], value: 'note' }], undefined))
console.log()
console.log('patches written:', JSON.stringify(writes, null, 2))

process.exit(0)
