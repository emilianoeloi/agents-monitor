'use strict'

const fs = require('node:fs')
const crypto = require('node:crypto')

const allowed = new Set([
  'sessionStart', 'userPromptSubmitted', 'postToolUse', 'postToolUseFailure',
  'subagentStart', 'subagentStop', 'agentStop', 'sessionEnd',
])

function collect(kind, input, now = Date.now()) {
  if (!allowed.has(kind)) throw new Error('Unsupported Copilot hook event')
  if (!input || typeof input !== 'object' || typeof input.sessionId !== 'string' || !input.sessionId) {
    throw new Error('Copilot hook payload has no sessionId')
  }
  const timestamp = typeof input.timestamp === 'number' && Number.isFinite(input.timestamp)
    ? input.timestamp : now
  const event = {
    session: crypto.createHash('sha256').update(input.sessionId).digest('hex'),
    kind,
    at: timestamp,
  }
  if ((kind === 'postToolUse' || kind === 'postToolUseFailure') &&
      typeof input.toolName === 'string' && /^[a-zA-Z0-9_.:-]{1,120}$/.test(input.toolName)) {
    event.tool = input.toolName
  }
  return event
}

if (require.main === module) {
  try {
    const [kind, logPath] = process.argv.slice(2)
    if (!logPath) throw new Error('Missing event log path')
    let input
    try {
      input = JSON.parse(fs.readFileSync(0, 'utf8'))
    } catch {
      throw new Error('Invalid Copilot hook JSON')
    }
    const event = collect(kind, input)
    fs.appendFileSync(logPath, JSON.stringify(event) + '\n', { encoding: 'utf8', mode: 0o600 })
    process.stdout.write('{}\n')
  } catch (error) {
    process.stderr.write(`Agents Monitor hook: ${error instanceof Error ? error.message : 'unknown error'}\n`)
    process.exitCode = 1
  }
}

module.exports = { collect }
