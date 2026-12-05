import { emptySnapshot, MAIN, toolCategory } from '../../hooks/model'
import type { Snapshot } from '../../types'

export const kinds = [
  'sessionStart', 'userPromptSubmitted', 'postToolUse', 'postToolUseFailure',
  'subagentStart', 'subagentStop', 'agentStop', 'sessionEnd',
] as const
type Kind = typeof kinds[number]
export type Event = { session: string; kind: Kind; at: number; tool?: string }

export function parseEvents(text: string): Event[] {
  const events: Event[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      throw new Error('Invalid event log: a line is not valid JSON')
    }
    if (typeof value !== 'object' || value === null) throw new Error('Invalid event log: expected an object')
    const row = value as Record<string, unknown>
    if (typeof row.session !== 'string' || !/^[a-f0-9]{64}$/.test(row.session) ||
        typeof row.kind !== 'string' || !kinds.some(kind => kind === row.kind) ||
        typeof row.at !== 'number' || !Number.isFinite(row.at) ||
        (row.tool !== undefined && (typeof row.tool !== 'string' || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(row.tool)))) {
      throw new Error('Invalid event log: malformed event')
    }
    events.push({ session: row.session, kind: row.kind as Kind, at: row.at, ...(typeof row.tool === 'string' ? { tool: row.tool } : {}) })
  }
  return events.sort((a, b) => a.at - b.at)
}

export function sessionEvents(events: Event[], session: string): Event[] {
  return events.filter(event => event.session === session).slice(-200)
}

export function snapshot(events: Event[], now: number): Snapshot {
  const s = emptySnapshot(events[0]?.at ?? now)
  const main = s.agents[MAIN]
  if (!main) throw new Error('Missing main agent in snapshot')
  for (const event of events) {
    const tool = event.tool ?? 'tool'
    const isTool = event.kind === 'postToolUse' || event.kind === 'postToolUseFailure'
    const isError = event.kind === 'postToolUseFailure'
    const category = isTool ? toolCategory(tool, {}) : event.kind === 'subagentStart' ? 'spawn' : event.kind === 'subagentStop' ? 'done' : 'other'
    const text = isTool ? `${tool} · ${isError ? 'failed' : 'completed'}` : ({
      sessionStart: 'session started or resumed',
      userPromptSubmitted: 'prompt submitted',
      subagentStart: 'subagent started',
      subagentStop: 'subagent stopped',
      agentStop: 'agent turn stopped',
      sessionEnd: 'session ended',
    } as Partial<Record<Kind, string>>)[event.kind] ?? event.kind
    if (isTool) {
      main.tools += 1
      if (isError) main.errors += 1
      main.marks.push({ at: event.at, category: toolCategory(tool, {}) })
    }
    s.feed.push({ at: event.at, agentId: MAIN, category, text, isError })
  }
  return s
}
