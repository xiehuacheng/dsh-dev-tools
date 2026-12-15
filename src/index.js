/**
 * Host half of `@orange/dsh-dev-tools`.
 *
 * It contributes no service and no tool: its whole job is to declare a
 * CONFIG SCHEMA. In this deployment the settings wire is backed by the active
 * profile's patch, so a mounted entry that declares a schema becomes a
 * namespace the browser can read and write through `remote.settings`
 * (`describe` / `update` / `mutate`). The schema below is therefore the
 * storage contract for the two composer tools, and the values live in the
 * profile's `cordis.patch.yml` under `dev-tools.config`.
 *
 * Two rules make that work, and both are easy to get wrong:
 *
 * - `Config` must be a schemastery schema carrying `toJSON()`; the settings
 *   service ignores any other shape, so a `~standard` validator object would
 *   mount fine and simply never appear on the wire.
 * - EVERY field the browser writes must be marked `.volatile()`. The settings
 *   form is built from volatile paths only, and a write to a non-volatile path
 *   is rejected — a schema with no volatile field is dropped from `describe()`
 *   entirely.
 *
 * @module @orange/dsh-dev-tools
 */
import z from '@deepseek-ai/schemastery'

/** Cordis plugin name; stable, and the row id this namespace is keyed by. */
export const name = 'dev-tools'

/**
 * One saved prompt. `id` is opaque and client-minted; `title` is the list
 * label, `body` is what the copy button puts on the clipboard and what the
 * insert button writes into the composer.
 */
const promptSchema = z.object({
  id: z.string().required(),
  title: z.string().default(''),
  body: z.string().required(),
})

/**
 * The two composer tools' persisted state.
 *
 * `prompts` is one flat list shared by every session. `memos` is a DICT keyed
 * by project, because a memo belongs to the thing you are working on rather
 * than to one conversation: every session in the same working directory reads
 * and writes the same entry. The browser addresses one project with a path op
 * (`['memos', <cwd>]`), so a write to one project's note cannot disturb
 * another's.
 *
 * Defaults are deliberately empty: the feature is a place to put your own
 * text, and pre-seeding it with example prompts would look like user data.
 */
export const Config = z.object({
  prompts: z.array(promptSchema).default([]).volatile(),
  memos: z.dict(z.string()).default({}).volatile(),
})

/**
 * Nothing to do at apply time.
 *
 * The row exists to be described, not to run: mounting it is what publishes
 * the namespace, and the settings service reads the schema off the fiber.
 */
export function apply() {}
