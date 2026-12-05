'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const Module = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const test = require('node:test')

test('configures without overwriting and opens the original renderer with recorded events', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-monitor-host-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const workspace = path.join(root, "workspace 'quoted'")
  fs.mkdirSync(workspace)
  const commands = new Map()
  const warnings = []
  const messages = []
  let disposePanel = () => {}
  const panel = {
    webview: {
      html: '',
      postMessage: async message => { messages.push(message); return true },
      onDidReceiveMessage: () => ({ dispose() {} }),
    },
    onDidDispose: callback => { disposePanel = callback; return { dispose() {} } },
  }
  const vscode = {
    workspace: { isTrusted: true, workspaceFolders: [{ name: 'test', uri: { scheme: 'file', fsPath: workspace, toString: () => `file://${workspace}` } }] },
    ViewColumn: { One: 1 },
    commands: { registerCommand: (name, callback) => { commands.set(name, callback); return { dispose() {} } } },
    window: {
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
      showWarningMessage: async (message, options) => { warnings.push(message); return options?.modal ? 'Criar hooks' : undefined },
      showInformationMessage: async () => {},
      showErrorMessage: async message => { throw new Error(message) },
      createWebviewPanel: () => panel,
    },
  }
  const load = Module._load
  Module._load = function (request, ...args) {
    return request === 'vscode' ? vscode : load.call(this, request, ...args)
  }
  let extension
  try {
    extension = require('../dist/integrations/vscode/extension.js')
  } finally {
    Module._load = load
  }
  const context = {
    subscriptions: [],
    globalStorageUri: { fsPath: path.join(root, "storage 'quoted'") },
    asAbsolutePath: name => path.resolve(__dirname, '..', name),
  }
  extension.activate(context)
  await commands.get('agentsMonitor.configure')()
  const configPath = path.join(workspace, '.github/hooks/agents-monitor-copilot.json')
  const original = fs.readFileSync(configPath, 'utf8')
  const config = JSON.parse(original)
  assert.equal(config.hooks.preToolUse, undefined)
  assert.equal(config.hooks.postToolUse.length, 1)
  await commands.get('agentsMonitor.configure')()
  assert.equal(fs.readFileSync(configPath, 'utf8'), original)
  assert.ok(warnings.some(text => text.includes('já existe')))

  if (process.platform !== 'win32') {
    const result = spawnSync('/bin/sh', ['-c', config.hooks.postToolUse[0].bash], {
      input: JSON.stringify({ sessionId: 'session-one', timestamp: Date.now(), toolName: 'Read', toolArgs: { path: '/private' } }),
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), '{}')
    await commands.get('agentsMonitor.open')()
    assert.match(panel.webview.html, /Content-Security-Policy/)
    assert.match(messages.at(-1).svg, /Read · completed/)
    assert.doesNotMatch(messages.at(-1).svg, /\/private/)
    assert.equal(messages.at(-1).sessions.length, 1)
    disposePanel()
  }
})
