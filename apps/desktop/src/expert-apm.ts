/** Expert Desktop's WebPro client. Main owns batching across welcome and workspace windows. */
import { createBrowserClient } from '@apmplus/web'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

const custom = z.object({
  name: z.enum(['expert_message_sent', 'expert_reply_first_text', 'expert_reply_finished', 'expert_endpoint_error', 'expert_cloud_error']),
  categories: z.record(z.string(), z.string()),
  metrics: z.record(z.string(), z.number()),
})

/** SDK request body and callbacks used by the Electron transport. */
interface Upload {
  url: string
  data: string
  success?: (response: unknown) => void
  fail?: (error: Error) => void
}

/** @param token - WebPro client ingestion token.
 * @param environment - Deployment label.
 * @param release - Desktop build version.
 * @param request - Electron network transport.
 * @returns reporting methods shared by the owned processes.
 */
export function createExpertApm(token: string, environment: string, release: string,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch) {
  const client = createBrowserClient()
  client.init({
    aid: 1003743, token, env: environment, release, pid: 'expert-desktop', userId: '',
    useLocalConfig: true, storageExpires: false,
    transport: {
      get: () => undefined,
      post: ({ url, data, success, fail }: Upload) => {
        void request(url, { method: 'POST', body: data, headers: { 'content-type': 'application/json' },
          redirect: 'error', signal: AbortSignal.timeout(10000) }).then(async (response) => {
          if (!response.ok) throw new Error('WebPro HTTP ' + response.status)
          if (environment === 'test') console.info('Expert APM upload', response.status, response.headers.get('x-tt-logid') ?? '')
          success?.(undefined)
        }).catch(() => { console.warn('Expert APM upload failed'); fail?.(new Error('WebPro upload failed')) })
      },
    },
    plugins: { ajax: false, fetch: false, pageview: false, breadcrumb: false, jsError: false, resource: false,
      resourceError: false, performance: false, tti: false, fmp: false },
  })
  client.on('beforeSend', value => ({ ...value, common: { ...value.common, env: environment, release,
    url: 'dsh-app://app/' + value.common.pid } }))
  client.start()
  function event(name: string, categories: Record<string, string>, metrics: Record<string, number> = {}) {
    client.sendEvent?.({ name, categories: { ...categories, environment }, metrics })
  }
  return {
    event,
    pageview(page: 'welcome' | 'workspace') {
      client.set({ pid: page, viewId: randomUUID() })
      client.report({ ev_type: 'pageview', payload: { pid: page, source: 'user-set' } })
    },
    identify(id: unknown) { client.config({ userId: typeof id === 'string' && /^\d{1,16}$/.test(id) ? id : '' }) },
    error(source: string, name: string, message: string, stack?: string) {
      // Keep frames local to shipped JS. Drop URLs, token-like values and filesystem paths from diagnostics.
      const safe = (message.split('\n', 1)[0] ?? '')
        .replace(/(?:https?:\/\/|file:\/\/|Bearer\s+)\S+|[\w.-]{32,}|(?:\/Users\/|[A-Z]:\\)\S+/gi, '[redacted]').slice(0, 300)
      const frames = stack?.split('\n').slice(1, 16).flatMap((line) => {
        const match = /([\w.-]+\.(?:m?js|cjs):\d+:\d+)\)?$/.exec(line)
        return match ? ['    at ' + match[1]] : []
      }).join('\n')
      client.report({ ev_type: 'js_error', payload: { error: { name, message: safe, ...(frames ? { stack: frames } : {}) },
        breadcrumbs: [], source: { type: source } } })
    },
    channel: { attach: () => (message: unknown) => {
      if (!message || typeof message !== 'object' || !('type' in message) || message.type !== 'expert-apm') return false
      const parsed = custom.safeParse('event' in message ? message.event : undefined)
      if (parsed.success) event(parsed.data.name, parsed.data.categories, parsed.data.metrics)
      return true
    } },
    flush() { client.getSender()?.flush() },
  }
}

/** Main-owned reporter, omitted in the standard edition. */
export type ExpertApm = ReturnType<typeof createExpertApm>
