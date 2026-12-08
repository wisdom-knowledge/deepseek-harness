import { expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { MockAdapter, textResponse } from '../../../packages/core/agent-loop/tests/mock-adapter.ts'
import { installExpertApm } from '../src/expert-apm.ts'

it('tracks two queued human turns, a streamed reply and a terminal 503', async () => {
  const ctx = new Context()
  try {
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(AgentLoop, { agents: [] })
    ctx.llm.registerAdapter(['mock'], new MockAdapter([textResponse('first reply'), [
      { type: 'finish', reason: { kind: 'error', failure: { code: 'SERVER', message: '503 temporarily unavailable' } } },
    ]]))
    const send = vi.fn(async (_message: object) => {})
    installExpertApm(ctx, send)
    const agent = await ctx.agentLoop.create(SessionId('chat'), { provider: 'mock', model: 'mock' })
    for (const text of ['private first prompt', 'private second prompt']) {
      agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    }
    await agent.whenIdle()
    const events = send.mock.calls.map(([message]) => message)
    expect(events).toEqual(expect.arrayContaining([
      { type: 'expert-apm', event: { name: 'expert_message_sent', categories: { session_id: 'chat', turn: '1' }, metrics: { turn: 1 } } },
      { type: 'expert-apm', event: { name: 'expert_message_sent', categories: { session_id: 'chat', turn: '2' }, metrics: { turn: 2 } } },
      { type: 'expert-apm', event: expect.objectContaining({ name: 'expert_reply_first_text', metrics: { turn: 1, duration_ms: expect.any(Number) } }) },
      { type: 'expert-apm', event: expect.objectContaining({ name: 'expert_endpoint_error', categories: { session_id: 'chat', turn: '2', code: 'SERVER', stage: 'terminal', status: '503' } }) },
    ]))
    expect(events).toHaveLength(6)
    expect(JSON.stringify(events)).not.toMatch(/private|first reply/)
  } finally { await ctx.fiber.dispose() }
})
