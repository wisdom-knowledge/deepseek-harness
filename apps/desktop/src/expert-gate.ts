/** Main-process client for the expert cloud function. Credentials never cross welcome IPC. */
import { z } from 'zod'
import type { ExpertGateIssue } from './welcome-api.ts'

const denied = z.enum(['uuid', 'talent', 'unassigned', 'binding', 'project', 'rejected', 'approved',
  'inventory', 'key_conflict', 'identity', 'network', 'response'])
const granted = z.object({ allowed: z.literal(true), api_key: z.string().regex(/^[\x21-\x7e]+$/u) })
/** Credentials issued for the claimed question. modelExpiresAt is Unix milliseconds. */
export const expertAccessSchema = z.object({
  talentId: z.string().regex(/^\d+$/).optional(),
  ticket: z.string().min(1),
  modelKey: z.string().regex(/^[\x21-\x7e]+$/u).refine(key => !key.startsWith('dsh1.')),
  modelExpiresAt: z.number().int().positive(),
}).refine(access => access.ticket !== access.modelKey)
/** Credentials consumed only by the main process and its owned Host. */
export type ExpertAccess = z.infer<typeof expertAccessSchema>
type Admission = { issue: ExpertGateIssue; businessFailure?: true } | { access: ExpertAccess }

/**
 * Verify the assignment within 60 seconds, including one retry for a temporary upstream failure.
 * @param uuid - Question identifier from the form.
 * @param talentId - Claimant's decimal ID.
 * @param origin - HTTPS origin of the expert gateway.
 * @param request - Main-process transport for the authenticated gateway.
 * @param deviceToken - Managed test-device credential for the test gateway.
 * @returns a localized failure code or this run's model credential.
 */
export async function requestExpertKey(
  uuid: unknown, talentId: unknown, origin: string | undefined, request = fetch, deviceToken?: string,
): Promise<Admission> {
  if (typeof uuid !== 'string' || !uuid.trim()) return { issue: 'uuid' }
  if (typeof talentId !== 'string' || !/^\d+$/.test(talentId) || !Number.isSafeInteger(Number(talentId)) || Number(talentId) <= 0) {
    return { issue: 'talent' }
  }
  if (!origin || !URL.canParse(origin)) return { issue: 'network' }
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return { issue: 'network' }
  let response: Response
  try {
    const endpoint = new URL('/v2/questions/claim-key', url)
    const options: RequestInit = {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(deviceToken ? { Authorization: 'Bearer ' + deviceToken } : {}) },
      body: JSON.stringify({ uuid: uuid.trim(), talent_id: Number(talentId) }),
      cache: 'no-store', redirect: 'error', credentials: 'include', signal: AbortSignal.timeout(60_000),
    }
    response = await request(endpoint, options)
    if (response.status === 503) {
      const body: unknown = await response.json().catch(() => null)
      if (z.object({ error: z.literal('network') }).safeParse(body).success) response = await request(endpoint, options)
    }
  } catch { return { issue: 'network' } }
  if (response.status === 401 || response.status === 403) return { issue: 'identity' }
  if (response.status === 503) return { issue: 'service_unavailable' }
  if (!response.ok) return { issue: response.status === 502 ? 'response' : 'network' }
  try {
    const body: unknown = await response.json()
    const key = granted.safeParse(body)
    if (key.success) {
      const model = z.object({ model_access: z.object({ api_key: z.string(), expires_at: z.number().int().positive() }) }).safeParse(body)
      if (!model.success) return { issue: 'model_key', businessFailure: true }
      const access = expertAccessSchema.safeParse({ talentId, ticket: key.data.api_key, modelKey: model.data.model_access.api_key,
        modelExpiresAt: model.data.model_access.expires_at * 1000 })
      if (!access.success || access.data.modelExpiresAt <= Date.now()) return { issue: 'model_key', businessFailure: true }
      return { access: access.data }
    }
    const failure = z.object({ allowed: z.literal(false), reason: denied }).safeParse(body)
    return { issue: failure.success ? failure.data.reason : 'response', businessFailure: true }
  } catch { return { issue: 'response', businessFailure: true } }
}
