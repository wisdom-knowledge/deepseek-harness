import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchExpertConfig, resolveExpertEnvironment } from '../src/expert-environment.ts'

afterEach(() => vi.unstubAllGlobals())

it('reads the configured model from the selected gateway and rejects unusable responses', async () => {
  const { origin } = resolveExpertEnvironment()
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ modelId: 'provider/model-b:2' }))
    .mockResolvedValueOnce(Response.json({ modelId: 'bad id' })).mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  await expect(fetchExpertConfig(origin, '1.0.0')).resolves.toEqual({ modelId: 'provider/model-b:2', availableVersion: null })
  expect(fetch).toHaveBeenCalledWith(new URL('/desktop-config/config', origin), expect.objectContaining({ cache: 'no-store' }))
  await expect(fetchExpertConfig(origin, '1.0.0')).rejects.toThrow('模型配置')
  await expect(fetchExpertConfig(origin, '1.0.0')).rejects.toThrow('模型配置')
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
    expect(test.productName).not.toBe(production.productName)
    expect(() => resolveExpertEnvironment('test', production.origin)).toThrow()
    expect(() => resolveExpertEnvironment('staging')).toThrow()
  })
})
