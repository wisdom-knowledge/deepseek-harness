import { describe, expect, it, vi } from 'vitest'
import { requestExpertKey } from '../src/expert-gate.ts'

const origin = 'https://expert.example.test'
const modelAccess = { api_key: 'client-model-key', expires_at: 4_000_000_000 }
describe('expert key admission', () => {
  it.each(['uuid', 'binding', 'unassigned', 'project', 'rejected', 'approved', 'inventory', 'key_conflict'])(
    'keeps %s decisions outside the workspace', async (reason) => {
      const fetch = vi.fn(async () => Response.json({ allowed: false, reason }))
      expect(await requestExpertKey(' question ', '17', origin, fetch)).toEqual({ issue: reason, businessFailure: true })
      expect(fetch).toHaveBeenCalledWith(new URL(origin + '/v2/questions/claim-key'), expect.objectContaining({
        body: JSON.stringify({ uuid: 'question', talent_id: 17 }), redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
      }))
    },
  )
  it('reads the current assignment on every submission', async () => {
    using timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ allowed: true, api_key: 'fixture-a', model_access: modelAccess }))
      .mockResolvedValueOnce(Response.json({ allowed: true, api_key: 'fixture-b', model_access: modelAccess }))
    for (const ticket of ['fixture-a', 'fixture-b']) {
      expect(await requestExpertKey('question', '4', origin, fetch)).toEqual({ access: {
        ticket, talentId: '4', modelKey: modelAccess.api_key, modelExpiresAt: modelAccess.expires_at * 1000,
      } })
    }
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(timeout.mock.calls).toEqual([[60_000], [60_000]])
  })
  it('retries one temporary upstream failure within the same deadline', async () => {
    const temporary = () => Response.json({ error: 'network' }, { status: 503 })
    const fetch = vi.fn().mockResolvedValueOnce(temporary()).mockResolvedValueOnce(Response.json({ allowed: true, api_key: 'ticket', model_access: modelAccess }))
    expect(await requestExpertKey('question', '4', origin, fetch)).toMatchObject({ access: { ticket: 'ticket', modelKey: modelAccess.api_key } })
    expect(fetch.mock.calls[1]).toEqual(fetch.mock.calls[0])
    fetch.mockClear().mockResolvedValueOnce(temporary()).mockResolvedValueOnce(temporary())
    expect(await requestExpertKey('question', '4', origin, fetch)).toEqual({ issue: 'service_unavailable' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('blocks local input errors, incomplete responses and unavailable services', async () => {
    const offline = vi.fn(async () => { throw new Error('offline') })
    for (const talent of ['', '0', '-1', '4.5', 'abc', '9007199254740992']) {
      expect(await requestExpertKey('question', talent, origin, offline)).toEqual({ issue: 'talent' })
    }
    expect(await requestExpertKey(' ', '17', origin, offline)).toEqual({ issue: 'uuid' })
    expect(await requestExpertKey('question', '17', undefined, offline)).toEqual({ issue: 'network' })
    expect(offline).not.toHaveBeenCalled()
    expect(await requestExpertKey('question', '17', origin, offline)).toEqual({ issue: 'network' })
    for (const response of [Response.json({ allowed: true }), Response.json({ allowed: true, api_key: '  ' }), new Response('bad')]) {
      expect(await requestExpertKey('question', '17', origin, async () => response)).toEqual({ issue: 'response', businessFailure: true })
    }
    expect(await requestExpertKey('question', '17', origin, async () => new Response(null, { status: 403 }))).toEqual({ issue: 'identity' })
    expect(await requestExpertKey('question', '17', origin, async () => new Response(null, { status: 503 }))).toEqual({ issue: 'service_unavailable' })
  })
})
