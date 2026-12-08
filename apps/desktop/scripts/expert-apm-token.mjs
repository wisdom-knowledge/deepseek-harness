import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** @param {NodeJS.ProcessEnv} env - Expert launch or packaging environment.
 * @returns {string | undefined} Public client ingestion token for WebPro 1003743.
 */
export function expertApmToken(env) {
  if (env.DSH_EXPERT_APM_TOKEN?.trim()) return env.DSH_EXPERT_APM_TOKEN.trim()
  try { return readFileSync(join(homedir(), '.config', 'dsh-expert', 'apm-1003743.token'), 'utf8').trim() || undefined }
  catch (error) {
    if (error?.code === 'ENOENT') return undefined
    throw error
  }
}
