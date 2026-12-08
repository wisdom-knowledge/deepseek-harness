import { EXPERT_DESKTOP_NAME } from './product-name.ts'
import { expertMessages } from './expert-locale.ts'
import { gt, valid } from 'semver'

const origins = {
  test: 'https://s3doon0od5girpj4b0bgh.apigateway-cn-beijing.volceapi.com',
  production: 'https://sugv0ckfusvhup0cl30gn.apigateway-cn-beijing.volceapi.com',
}

/** Read model selection and optional release information for this expert App launch.
 * @param origin - Gateway of the selected deployment.
 * @param installedVersion - Version reported by the running Desktop build.
 * @returns The selected model and a newer release version when available.
 */
export async function fetchExpertConfig(
  origin: string,
  installedVersion: string,
): Promise<{ modelId: string; availableVersion: string | null }> {
  try {
    const response = await fetch(new URL('/desktop-config/config', origin), {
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
    throw new Error(expertMessages.modelConfigUnavailable, { cause })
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
  return { environment, origin: origins[environment], productName: test ? EXPERT_DESKTOP_NAME + '（测试）' : EXPERT_DESKTOP_NAME,
    profileName: test ? '智能知识出题助手-测试' : '智能知识出题助手' } as const
}
