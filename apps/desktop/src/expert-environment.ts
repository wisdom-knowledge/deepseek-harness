import { EXPERT_DESKTOP_NAME } from './product-name.ts'
import { gt, valid } from 'semver'

const defaultModelId = 'gpt-6.1-sol'

const origins = {
  test: 'https://s3doon0od5girpj4b0bgh.apigateway-cn-beijing.volceapi.com',
  production: 'https://sugv0ckfusvhup0cl30gn.apigateway-cn-beijing.volceapi.com',
}

/** Read launch configuration within eight seconds; failures use the bundled model and are logged.
 * @param origin - Gateway of the selected deployment.
 * @param installedVersion - Version reported by the running Desktop build.
 * @param request - Gateway transport; Desktop supplies Electron's system-proxy-aware fetch.
 * @returns The selected model and a newer release version, or the bundled model with no release information.
 */
export async function fetchExpertConfig(
  origin: string,
  installedVersion: string,
  request: (url: URL, init: RequestInit) => Promise<Response> = fetch,
): Promise<{ modelId: string; availableVersion: string | null }> {
  try {
    const response = await request(new URL('/desktop-config/config', origin), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const config: unknown = await response.json()
    if (!config || typeof config !== 'object' || !('modelId' in config) || typeof config.modelId !== 'string'
      || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/u.test(config.modelId) || config.modelId !== config.modelId.trim()) {
      throw new Error('Invalid modelId')
    }
    const latest = 'latestVersion' in config && typeof config.latestVersion === 'string' ? config.latestVersion : null
    const availableVersion = latest && valid(latest) && valid(installedVersion) && gt(latest, installedVersion) ? latest : null
    return { modelId: config.modelId, availableVersion }
  } catch (cause) {
    console.warn(`Expert model configuration unavailable; using bundled model ${defaultModelId}`, cause)
    return { modelId: defaultModelId, availableVersion: null }
  }
}

/** Select the fixed gateway and local profile before Electron opens storage.
 * @param environment - Build or launch environment, defaulting to test for local work.
 * @param origin - Optional gateway setting, which must agree with the environment.
 * @returns the deployment identity, gateway and profile names.
 */
export function resolveExpertEnvironment(environment: unknown = 'test', origin?: unknown) {
  if (environment !== 'test' && environment !== 'production') throw new Error('Invalid expert environment')
  if (origin !== undefined && origin !== origins[environment]) throw new Error('Expert gateway does not match the environment')
  const test = environment === 'test'
  return { environment, origin: origins[environment], productName: EXPERT_DESKTOP_NAME,
    profileName: test ? '智能知识出题助手-测试' : '智能知识出题助手' } as const
}
