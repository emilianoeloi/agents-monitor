# Agents Monitor para GitHub Copilot no VS Code

Esta integração é adicional: não substitui nem altera os hooks do Claude Code.
O painel utiliza o mesmo renderizador SVG e as mesmas primitivas visuais do
projeto original, com uma visualização específica para os eventos do Copilot.

## Preparar e executar

Requisitos: VS Code 1.100 ou posterior, GitHub Copilot com agent hooks habilitados,
Node.js e npm no host onde a extensão e os hooks serão executados. Hooks Copilot
estão em prévia e exigem um workspace confiável. A disponibilidade pode depender
de políticas da organização.

1. Na raiz deste repositório, execute:

   ```sh
   npm --prefix integrations/vscode install
   npm --prefix integrations/vscode run build
   code --extensionDevelopmentPath="$(pwd)/integrations/vscode"
   ```

   Use `code-insiders` no lugar de `code` se utilizar o VS Code Insiders.
   Esse comando abre uma janela de desenvolvimento da extensão; mantenha este
   repositório disponível enquanto a usa. Em outros sistemas, informe o caminho
   absoluto para `integrations/vscode` no argumento `--extensionDevelopmentPath`.

2. Na janela de desenvolvimento, abra a pasta do projeto que deseja monitorar e
   confie nela. Na paleta de comandos, execute **Agents Monitor: Configure
   Copilot Hooks for Workspace** e confirme. Em workspaces com várias pastas,
   escolha a pasta desejada.
3. Execute **Agents Monitor: Open Copilot Monitor**. Para reabrir o painel,
   basta executar esse comando novamente; não é necessário reconfigurar.
4. No Chat, selecione **Copilot** em **Session Target** e inicie uma nova sessão.
   Use uma ferramenta e acompanhe os eventos. Escolha a sessão pelo identificador
   reduzido e ajuste a janela da timeline no painel.

A configuração é criada em `.github/hooks/agents-monitor-copilot.json` da pasta
escolhida, sem sobrescrever arquivos existentes. Ela contém caminhos absolutos
específicos da instalação e **não deve ser compartilhada ou versionada**. Se a
extensão mudar de local, revise ou remova esse arquivo e configure novamente.
Para desativar a coleta, remova somente esse arquivo de configuração. Outros
hooks não são modificados.

## Dados e limitações

- Os hooks registram horário, tipo de evento, nome de ferramenta quando
  disponível e um hash do identificador da sessão. Prompts, argumentos,
  respostas, caminhos e conteúdo de arquivos não são registrados.
- Os logs locais ficam no armazenamento global da extensão, separados por
  workspace. Permanecem no disco até serem removidos pelo usuário e não possuem
  rotação automática. O painel considera os 200 eventos mais recentes da sessão
  selecionada; os totais refletem apenas esses eventos. Após configurar, veja
  o caminho do arquivo em **Output → Agents Monitor**. Para apagá-lo, primeiro
  desative a coleta removendo o arquivo de configuração e depois remova o log.
- Ferramentas aparecem somente depois de concluírem ou falharem. Não é instalado
  `preToolUse`, portanto o painel não mostra ferramentas em execução. Hooks
  retornam `{}` e não aprovam nem bloqueiam ações intencionalmente.
- Inícios e términos de subagentes são apenas notificações: não são associados
  entre si nem utilizados para inferir estados ou durações. Algumas categorias
  de subagente podem não emitir esses eventos.
- Hooks não fornecem métricas de tokens, contexto, custo, wiki ou advisor para
  esta integração; o painel as indica como indisponíveis.
- Este fluxo é para sessões Copilot locais no host da extensão; não configura
  sessões em nuvem. Em SSH ou containers, caminhos e Node.js precisam existir
  no ambiente em que o Copilot executa os hooks.

Se não houver eventos, confira o alvo da sessão, a confiança do workspace, o
Node.js no PATH e a página **Hooks** em Agent Customizations. Para erros do
painel, consulte **Output → Agents Monitor**. Reinicie a sessão Copilot após
criar os hooks.

Referências: [hooks no VS Code](https://code.visualstudio.com/docs/agent-customization/hooks)
e [referência dos hooks do Copilot](https://docs.github.com/en/copilot/reference/hooks-reference).
