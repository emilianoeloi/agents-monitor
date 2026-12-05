import * as vscode from 'vscode'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { renderSvg } from '../../hooks/svg'
import { kinds, parseEvents, sessionEvents, snapshot } from './events'

const outputName = 'Agents Monitor'
const configName = 'agents-monitor-copilot.json'

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function logPath(context: vscode.ExtensionContext, folder: vscode.WorkspaceFolder): string {
  const hash = createHash('sha256').update(folder.uri.toString()).digest('hex')
  return path.join(context.globalStorageUri.fsPath, `${hash}.jsonl`)
}

async function workspace(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? []
  if (!folders.length) {
    void vscode.window.showErrorMessage('Agents Monitor: abra uma pasta de workspace primeiro.')
    return
  }
  const folder = folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Selecione o workspace para o Copilot Monitor' })
  if (folder && folder.uri.scheme !== 'file') {
    void vscode.window.showErrorMessage('Agents Monitor: este tipo de workspace não é suportado; use um workspace com acesso ao sistema de arquivos do host da extensão.')
    return
  }
  return folder
}

function quoteShell(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

async function configure(context: vscode.ExtensionContext, folder: vscode.WorkspaceFolder, output: vscode.OutputChannel): Promise<void> {
  if (!vscode.workspace.isTrusted) throw new Error('Confie no workspace antes de configurar os hooks.')
  const hookFile = path.join(folder.uri.fsPath, '.github', 'hooks', configName)
  const script = context.asAbsolutePath('collect.cjs')
  const log = logPath(context, folder)
  const answer = await vscode.window.showWarningMessage(
    `Criar ${hookFile}? Os hooks registrarão metadados locais nesta máquina, sem prompts, argumentos ou respostas. O arquivo conterá caminhos locais e não deve ser compartilhado.`,
    { modal: true },
    'Criar hooks',
  )
  if (answer !== 'Criar hooks') return
  await fs.mkdir(context.globalStorageUri.fsPath, { recursive: true, mode: 0o700 })
  await fs.appendFile(log, '', { mode: 0o600 })
  await fs.mkdir(path.dirname(hookFile), { recursive: true })
  const hooks = Object.fromEntries(kinds.map(kind => [kind, [{
    type: 'command',
    bash: `node ${quoteShell(script)} ${quoteShell(kind)} ${quoteShell(log)}`,
    powershell: `node ${quotePowerShell(script)} ${quotePowerShell(kind)} ${quotePowerShell(log)}`,
    timeoutSec: 10,
  }]]))
  try {
    await fs.writeFile(hookFile, JSON.stringify({ version: 1, hooks }, null, 2) + '\n', { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      void vscode.window.showWarningMessage(`Agents Monitor: ${hookFile} já existe e não foi alterado. Abra o painel ou revise o arquivo existente.`)
      return
    }
    throw error
  }
  output.appendLine(`Arquivo de eventos de ${folder.name}: ${log}`)
  void vscode.window.showInformationMessage('Agents Monitor: hooks criados. Selecione Session Target Copilot e inicie uma nova sessão.')
}

function html(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="pt-br"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
body{margin:0;background:#07070a;color:#f4f4f5;font:13px system-ui,sans-serif}
.bar{position:sticky;top:0;z-index:2;display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px 20px;background:#121217;border-bottom:1px solid #303038}
select,button{background:#24242b;color:#f4f4f5;border:1px solid #50505b;border-radius:6px;padding:6px}
.note{color:#a1a1aa} #status{padding:10px 20px;color:#a1a1aa} #stage svg{display:block;max-width:100%;height:auto;margin:auto}
</style></head><body>
<div class="bar"><label>Sessão <select id="session" aria-label="Sessão"></select></label>
<label>Timeline <select id="window"><option value="0">Completa</option><option value="900000">15 minutos</option><option value="3600000">1 hora</option></select></label>
<button id="latest">Mais recente</button><span class="note">Até 200 eventos recentes da sessão selecionada</span></div>
<div id="status" role="status">Aguardando eventos dos hooks.</div><div id="stage"></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const session = document.getElementById('session');
const windowSelect = document.getElementById('window');
const status = document.getElementById('status');
const stage = document.getElementById('stage');
session.addEventListener('change', () => vscode.postMessage({type:'session',value:session.value}));
windowSelect.addEventListener('change', () => vscode.postMessage({type:'window',value:Number(windowSelect.value)}));
document.getElementById('latest').addEventListener('click', () => vscode.postMessage({type:'latest'}));
let lastWidth=0;
const resize=()=>{const width=Math.round(document.documentElement.clientWidth);if(width!==lastWidth){lastWidth=width;vscode.postMessage({type:'width',value:width});}};
window.addEventListener('resize',resize);resize();
window.addEventListener('message', event => {
  const data=event.data;
  if(data.type !== 'render') return;
  const current=session.value;
  session.replaceChildren();
  for(const item of data.sessions){const option=document.createElement('option');option.value=item.id;option.textContent=item.label;session.append(option);}
  session.value=data.selected || current;
  status.textContent=data.status;
  stage.innerHTML=data.svg;
});
</script></body></html>`
}

async function open(context: vscode.ExtensionContext, folder: vscode.WorkspaceFolder, output: vscode.OutputChannel): Promise<void> {
  const panel = vscode.window.createWebviewPanel('agentsMonitorCopilot', `Agents Monitor · ${folder.name}`, vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true })
  panel.webview.html = html(randomBytes(16).toString('hex'))
  const file = logPath(context, folder)
  let selected = ''
  let width = 1100
  let windowMs = 0
  let disposed = false
  let running = false
  let lastError = ''
  let latest = ''

  const refresh = async () => {
    if (disposed || running) return
    running = true
    try {
      let text: string
      try {
        text = await fs.readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        text = ''
      }
      const events = parseEvents(text)
      const sessions = new Map<string, number>()
      for (const event of events) sessions.set(event.session, event.at)
      const ids = [...sessions.keys()].sort((a, b) => (sessions.get(b) ?? 0) - (sessions.get(a) ?? 0))
      latest = ids[0] ?? ''
      if (!selected || !sessions.has(selected)) selected = latest
      const selectedEvents = sessionEvents(events, selected)
      const now = Date.now()
      const svg = renderSvg(snapshot(selectedEvents, now), { width, now, windowMs, source: 'copilot' })
      if (!disposed) await panel.webview.postMessage({
        type: 'render', selected, svg,
        sessions: ids.map(id => ({ id, label: `${id.slice(0, 10)} · ${new Date(sessions.get(id) ?? 0).toLocaleString()}` })),
        status: selected ? `${selectedEvents.length} eventos observados. Ferramentas aparecem após concluir ou falhar.` : 'Aguardando eventos. Configure os hooks e inicie uma sessão Copilot.',
      })
      lastError = ''
    } catch (error) {
      const detail = message(error)
      if (detail !== lastError) {
        lastError = detail
        output.appendLine(`Falha ao ler eventos: ${detail}`)
        void vscode.window.showErrorMessage(`Agents Monitor: falha ao ler eventos. Consulte a saída ${outputName}.`)
      }
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => { void refresh() }, 1500)
  panel.onDidDispose(() => { disposed = true; clearInterval(timer) }, null, context.subscriptions)
  panel.webview.onDidReceiveMessage((value: unknown) => {
    if (!value || typeof value !== 'object') return
    const data = value as Record<string, unknown>
    if (data.type === 'session' && typeof data.value === 'string' && /^[a-f0-9]{64}$/.test(data.value)) selected = data.value
    else if (data.type === 'window' && (data.value === 0 || data.value === 900000 || data.value === 3600000)) windowMs = data.value
    else if (data.type === 'width' && typeof data.value === 'number' && Number.isFinite(data.value)) width = Math.max(340, Math.min(1600, data.value))
    else if (data.type === 'latest') selected = latest
    else return
    void refresh()
  }, null, context.subscriptions)
  await refresh()
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel(outputName)
  context.subscriptions.push(output)
  const register = (id: string, action: (folder: vscode.WorkspaceFolder) => Promise<void>) => {
    context.subscriptions.push(vscode.commands.registerCommand(id, async () => {
      try {
        const folder = await workspace()
        if (folder) await action(folder)
      } catch (error) {
        output.appendLine(`${id}: ${message(error)}`)
        void vscode.window.showErrorMessage(`Agents Monitor: ${message(error)}`)
      }
    }))
  }
  register('agentsMonitor.configure', folder => configure(context, folder, output))
  register('agentsMonitor.open', folder => open(context, folder, output))
}
