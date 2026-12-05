'use strict'

const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { collect } = require('../collect.cjs')
const { parseEvents, sessionEvents, snapshot } = require('../dist/integrations/vscode/events.js')
const { renderSvg } = require('../dist/hooks/svg.js')

const script = path.resolve(__dirname, '../collect.cjs')
const base = { sessionId: 'private-session', timestamp: 1000, prompt: 'private-prompt', toolArgs: { secret: 'private-args' }, result: 'private-result' }

test('only allowlisted metadata is persisted; invalid input never prints private payload', () => {
  const event = collect('postToolUse', { ...base, toolName: 'Read' })
  assert.deepEqual(Object.keys(event), ['session', 'kind', 'at', 'tool'])
  assert.match(event.session, /^[a-f0-9]{64}$/)
  assert.equal(event.tool, 'Read')
  assert.equal(collect('postToolUse', { ...base, toolName: 'secret /path' }).tool, undefined)
  assert.throws(() => collect('sessionStart', {}), /no sessionId/)
  const result = spawnSync(process.execPath, [script, 'sessionStart', '/unused'], { input: '{"prompt":"private-prompt"', encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(result.stderr, /private-prompt/)
})

test('concurrent hook processes append complete records and return no decision', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-monitor-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'events.jsonl')
  const run = i => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, 'postToolUse', file], { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(stderr)))
    child.stdin.end(JSON.stringify({ ...base, timestamp: 1000 + i, toolName: 'Read' }))
  })
  const outputs = await Promise.all(Array.from({ length: 20 }, (_, i) => run(i)))
  assert.ok(outputs.every(output => output.trim() === '{}'))
  const log = fs.readFileSync(file, 'utf8')
  assert.equal(parseEvents(log).length, 20)
  assert.doesNotMatch(log, /private-session|private-prompt|private-args|private-result/)
})

test('sessions are separated and subagent notifications do not imply identity or active status', () => {
  const a = [
    collect('subagentStart', { ...base, agentName: 'secret', timestamp: 1001 }),
    collect('subagentStart', { ...base, timestamp: 1002 }),
    collect('subagentStop', { ...base, agentId: 'unmatched', timestamp: 1003 }),
    collect('postToolUseFailure', { ...base, toolName: 'Read', timestamp: 1004 }),
  ]
  const b = collect('postToolUse', { ...base, sessionId: 'second', toolName: 'Write', timestamp: 1005 })
  const selected = sessionEvents(parseEvents([...a, b].map(JSON.stringify).join('\n')), a[0].session)
  const s = snapshot(selected, 2000)
  assert.equal(selected.length, 4)
  assert.deepEqual(Object.keys(s.agents), ['main'])
  assert.equal(s.agents.main.status, 'idle')
  assert.equal(s.agents.main.tools, 1)
  assert.equal(s.agents.main.errors, 1)
  assert.equal(s.feed.filter(e => e.category === 'spawn').length, 2)
  for (const width of [340, 800, 1200]) {
    const svg = renderSvg(s, { width, now: 2000, source: 'copilot' })
    assert.match(svg, /COPILOT/)
    assert.match(svg, /Subagent events are not individual live status/)
    assert.match(svg, /Tokens, context and cost/)
    assert.doesNotMatch(svg, /unmatched|private-prompt|secret|Write · completed/)
    assert.doesNotMatch(svg, /advisor ·|Subagent context/)
  }
  assert.throws(() => parseEvents('not json'), /Invalid event log/)
})
