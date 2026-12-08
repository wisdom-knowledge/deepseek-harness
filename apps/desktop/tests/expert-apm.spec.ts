import { expect, it, vi } from 'vitest'
import { createExpertApm } from '../src/expert-apm.ts'

it.each(['test', 'production'])('labels SDK events and JS exceptions in %s', (environment) => {
  const post = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
  const apm = createExpertApm('ingestion-fixture', environment, '0.2.4', post)
  apm.pageview('welcome')
  apm.identify('00017')
  apm.event('expert_entry_result', { message: '暂时连不上项目服务。请检查网络后重试', result: 'failure' })
  apm.identify('23')
  apm.error('workspace', 'TypeError', 'Missing property')
  apm.flush()
  const payload = JSON.parse(String(post.mock.calls[0]?.[1]?.body))
  expect(payload.list).toMatchObject([
    { ev_type: 'pageview', common: { aid: 1003743, env: environment, pid: 'welcome', url: 'dsh-app://app/welcome' },
      payload: { pid: 'welcome', source: 'user-set' } },
    { ev_type: 'custom', common: { aid: 1003743, user_id: '00017', env: environment, release: '0.2.4' },
      payload: { categories: { environment, result: 'failure', message: '暂时连不上项目服务。请检查网络后重试' } } },
    { ev_type: 'js_error', common: { user_id: '23', env: environment }, payload: { error: { name: 'TypeError' } } },
  ])
})
