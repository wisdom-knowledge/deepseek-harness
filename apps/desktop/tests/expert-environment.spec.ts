import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchExpertConfig, resolveExpertEnvironment } from '../src/expert-environment.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('reads the configured model through the supplied gateway transport', async () => {
  const { origin } = resolveExpertEnvironment()
  const request = vi.fn().mockResolvedValueOnce(Response.json({ modelId: 'provider/model-b:2' }))
  await expect(fetchExpertConfig(origin, '1.0.0', request)).resolves.toEqual({ modelId: 'provider/model-b:2', availableVersion: null })
  expect(request).toHaveBeenCalledWith(new URL('/desktop-config/config', origin), expect.objectContaining({ cache: 'no-store', redirect: 'error' }))
})

it.each(['network', 'timeout', 'http', 'json', 'model'] as const)('starts with the bundled model after a %s configuration failure', async (failure) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const request = vi.fn<typeof fetch>(async () => {
    if (failure === 'network') throw new TypeError('fetch failed')
    if (failure === 'timeout') throw new DOMException('Request timed out', 'TimeoutError')
    if (failure === 'http') return new Response(null, { status: 503 })
    if (failure === 'json') return new Response('invalid JSON')
    return Response.json({ modelId: 'bad id', latestVersion: '99.0.0' })
  })
  await expect(fetchExpertConfig(resolveExpertEnvironment().origin, '0.2.5', request))
    .resolves.toEqual({ modelId: 'gpt-6.1-sol', availableVersion: null })
  expect(request).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('gpt-6.1-sol'), expect.any(Error))
})

it.each([
  ['0.2.9', '0.2.10', '0.2.10'], ['0.2.4', '0.2.4', null], ['0.3.0', '0.2.4', null],
  ['1.0.0-rc.2', '1.0.0-rc.10', '1.0.0-rc.10'], ['1.0.0-rc.1', '1.0.0', '1.0.0'],
  ['1.0.0+old', '1.0.0+new', null], ['dev', '1.0.0', null], ['1.0.0', 'bad', null],
  ['1.0.0', 42, null],
])('compares installed %s with published %s', async (installed, latestVersion, availableVersion) => {
  vi.stubGlobal('fetch', async () => Response.json({ modelId: 'model', latestVersion }))
  expect(await fetchExpertConfig(resolveExpertEnvironment().origin, String(installed))).toEqual({ modelId: 'model', availableVersion })
})

describe('expert environments', () => {
  it('defaults local work to the test profile and preserves the production profile', () => {
    const test = resolveExpertEnvironment()
    const production = resolveExpertEnvironment('production')
    expect(test.environment).toBe('test')
    expect(test.origin).not.toBe(production.origin)
    expect(test.profileName).not.toBe(production.profileName)
    expect(production.profileName).toBe('智能知识出题助手')
    expect(test.productName).toBe('一面千识出题助手')
    expect(test.productName).toBe(production.productName)
    expect(() => resolveExpertEnvironment('test', production.origin)).toThrow()
    expect(() => resolveExpertEnvironment('staging')).toThrow()
  })
})
