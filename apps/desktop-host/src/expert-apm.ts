/** Desktop Host observations for human submissions on root Sessions. */
import { channel } from 'node:diagnostics_channel'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import type { Session } from '@deepseek-ai/dsh-session'

interface Submission {
  readonly at: number
  firstText: boolean
}

/** @param ctx - Booted Desktop Host.
 * @param send - Main-process IPC for metadata-only observations.
 */
export function installExpertApm(ctx: Context, send: (message: object) => Promise<void>): void {
  const pending = new WeakMap<Session, Map<string, Submission>>()
  const active = new WeakMap<Session, Map<string, Submission>>()
  const sendEvent = (name: string, categories: Record<string, string>, metrics: Record<string, number>) => {
    void send({ type: 'expert-apm', event: { name, categories, metrics } }).catch(() => { ctx.logger.warn('Expert APM IPC unavailable') })
  }
  const uploads = channel('dsh.expert.trajectory-error')
  const upload = (failure: unknown) => {
    if (typeof failure === 'object' && failure && 'kind' in failure && typeof failure.kind === 'string') {
      sendEvent('expert_cloud_error', { route: 'trajectories', kind: failure.kind,
        ...('status' in failure && typeof failure.status === 'number' ? { status: String(failure.status) } : {}) }, {})
    }
  }
  ctx.effect(() => { uploads.subscribe(upload); return () => { uploads.unsubscribe(upload) } }, 'expert-apm: trajectory')
  ctx.on('agent/inbox/inserted', ({ agent, message }) => {
    const session = agent.session
    if (session.header.origin === 'subagent' || message.source.kind !== 'user') return
    const queue = pending.get(session) ?? new Map<string, Submission>()
    if (queue.has(message.id) || active.get(session)?.has(message.id)) return
    queue.set(message.id, { at: Date.now(), firstText: false })
    pending.set(session, queue)
    const { lastTurn, openTurnStartSeq } = ctx.agents.turnBoundaryOf(session)
    const position = agent.inbox.nextTurn.findIndex(item => item.id === message.id)
    const turn = lastTurn + (position >= 0 ? position + 1 : Number(openTurnStartSeq === null))
    sendEvent('expert_message_sent', { session_id: session.id, turn: String(turn) }, { turn })
  })
  ctx.on('agent/inbox/discarded', ({ agent, message }) => { pending.get(agent.session)?.delete(message.id) })
  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame.type !== 'chunk' || frame.chunk.type !== 'text-delta' || !frame.chunk.text) return
    const messages = active.get(agent.session)
    if (!messages?.size) return
    const turn = ctx.agents.turnBoundaryOf(agent.session).lastTurn
    for (const submission of messages.values()) {
      if (submission.firstText) continue
      submission.firstText = true
      sendEvent('expert_reply_first_text', { session_id: agent.session.id, turn: String(turn) },
        { turn, duration_ms: Math.max(0, frame.time - submission.at) })
    }
  })
  ctx.on('session/event', (session, event) => {
    if (session.header.origin === 'subagent') return
    if (event.type === 'user/message') {
      const item = pending.get(session)?.get(event.data.id)
      if (item) {
        pending.get(session)?.delete(event.data.id)
        const messages = active.get(session) ?? new Map<string, Submission>()
        messages.set(event.data.id, item)
        active.set(session, messages)
      }
      return
    }
    if (event.type !== 'turn/end' && event.type !== 'llm/retry') return
    const { turn } = event.data
    const categories = { session_id: session.id, turn: String(turn) }
    const failure = event.type === 'llm/retry' ? event.data.failure
      : event.data.reason.kind === 'error' ? event.data.reason.error : undefined
    if (failure) {
      // The pi-ai adapter can preserve the HTTP status only as the leading SDK error text.
      const status = failure.status ?? /^(?:HTTP\s+)?([45]\d\d)\b/i.exec(failure.message)?.[1]
      sendEvent('expert_endpoint_error', { ...categories, stage: event.type === 'llm/retry' ? 'retry' : 'terminal',
        code: failure.code, ...(status === undefined ? {} : { status: String(status) }) }, { turn })
    }
    if (event.type === 'turn/end') {
      for (const item of active.get(session)?.values() ?? []) sendEvent('expert_reply_finished',
        { ...categories, result: event.data.reason.kind, has_text: String(item.firstText) },
        { turn, duration_ms: Math.max(0, event.time - item.at) })
      active.delete(session)
    }
  })
}
