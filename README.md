# NineX — Moderação Discord

Painel web em português com Discord OAuth2, bot Discord, permissões baseadas em cargos, ações de moderação auditadas e banco SQLite persistente. O bot e o painel usam o mesmo serviço de moderação.

O arquivo de marca exibido no login e no painel é `public/ninex-logo.png`.

## Requisitos

- Node.js 20 ou superior.
- Uma aplicação e um bot no [Discord Developer Portal](https://discord.com/developers/applications). Conceda também **Gerenciar Webhooks** ao bot: o portal usa um webhook privado por canal para que respostas sejam exibidas com nome e avatar do autor autenticado. O token do webhook é armazenado criptografado com `SESSION_SECRET`.
- O bot convidado ao servidor com os escopos `bot` e `applications.commands`, intents privilegiados **Server Members Intent**, **Presence Intent** e **Message Content Intent** ativos e permissões de visualizar membros, gerenciar canais, consultar o registro de auditoria, banir, expulsar, moderar timeout e enviar mensagens nos canais de logs/boas-vindas. **Gerenciar Servidor** é necessário somente para a contenção anti-raid opcional.

## Configuração

1. No PowerShell do Windows, execute `npm.cmd install` (em outros terminais, `npm install`).
2. No PowerShell, copie `.env.example` para `.env` com `Copy-Item .env.example .env` e preencha as credenciais da aplicação Discord, o token do bot e o ID do servidor. Ao atualizar uma instalação existente, reinvite/atualize as permissões do bot incluindo **Gerenciar Webhooks**.
3. Configure `DISCORD_REDIRECT_URI` como URL de redirecionamento OAuth2 no Developer Portal. O escopo `identify` é suficiente: o painel verifica o vínculo e os cargos consultando o servidor com o bot.
4. Configure `SITE_OWNER_ROLE_ID` com o ID do cargo que será proprietário da NineX. Esse cargo recebe acesso total e o maior nível hierárquico no backend. Os cargos staff podem ser configurados por `STAFF_ROLE_PERMISSIONS` ou pela página **Equipe → Cargos e permissões**.
5. Gere valores aleatórios e independentes de pelo menos 32 caracteres para `SESSION_SECRET` e `BOT_API_KEY`; nunca publique `.env`. Mantenha `SESSION_SECRET` estável: trocar o valor invalida sessões e tokens de webhook já armazenados.
6. Inicie com `npm.cmd start` e abra `PUBLIC_URL`.

Para produção, use HTTPS, defina `NODE_ENV=production`, configure `PUBLIC_URL` e `DISCORD_REDIRECT_URI` com a mesma origem HTTPS e mantenha `.env` fora do controle de versão. SQLite guarda sessões, punições, notas internas, tickets e auditoria em `DATABASE_PATH`; anexos privados de denúncias, apelações e tickets ficam nas pastas `report-attachments`, `appeal-attachments` e `ticket-attachments` ao lado do banco, portanto todas precisam estar no Volume persistente.

## NineX Live

Membros do servidor podem criar salas e entrar com Discord. Convidados podem entrar em salas públicas ou por link de convite; salas privadas exigem o link, e convidados não podem criar salas nem usar ferramentas administrativas. Antes de entrar, cada pessoa confirma a conta Discord ou informa um nome. A identidade de convidado é preservada na sessão assinada e aparece como “Convidado” na sala.

Áudio e compartilhamento de tela usam WebRTC ponto a ponto, com vários servidores STUN padrão e uma tentativa automática de reiniciar conexões que falham. Isso não requer configuração adicional, mas não garante conexão em redes restritivas/NAT. Para essas redes, configure `TURN_URL`, `TURN_USERNAME` e `TURN_CREDENTIAL`; sem um relay TURN, algumas conexões podem não conseguir transmitir vídeo mesmo com a sinalização funcionando.

## Eventos da comunidade

- A agenda pública `/events` lista os próximos eventos e permite confirmar/cancelar presença após login Discord e verificação de membro do servidor. A capacidade configurada é respeitada no backend e o painel exibe as vagas ocupadas.
- Em **Comunicação → Eventos**, cargos com `settings.manage` podem criar e cancelar eventos, definir horário, local e limite de participantes. Os horários são armazenados em UTC e apresentados no fuso local do navegador.
- Opcionalmente, selecione um canal: o bot publica o evento ao criá-lo e envia um lembrete até uma hora antes. Menções são desativadas nas mensagens automáticas. O bot precisa conseguir visualizar e enviar mensagens no canal.

## Deploy no Railway

1. Envie o projeto para um repositório GitHub e crie um projeto Railway usando esse repositório. O Railway detecta o `package.json`; use `npm start` como comando de inicialização. O servidor já escuta a porta fornecida pela variável `PORT`.
2. Crie um **Volume**, conecte-o ao mesmo serviço que executa o NineX e configure o mount path `/data`. A Railway fornece `RAILWAY_VOLUME_MOUNT_PATH` automaticamente; o banco grava `moderation.sqlite` nesse local. Se definir `DATABASE_PATH`, ele precisa apontar para um arquivo dentro do mount path.
3. Gere um domínio público para o serviço e configure estas variáveis em **Variables** no Railway:
   - `NODE_ENV=production`
   - `TRUST_PROXY=1`
   - `PUBLIC_URL=https://SEU-DOMINIO.up.railway.app`
   - `DISCORD_REDIRECT_URI=https://SEU-DOMINIO.up.railway.app/auth/discord/callback`
   - `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN` e `DISCORD_GUILD_ID`
   - `SESSION_SECRET` e `BOT_API_KEY` como valores aleatórios independentes com pelo menos 32 caracteres
   - `SITE_OWNER_ROLE_ID` e, se usado, `STAFF_ROLE_PERMISSIONS`
4. Cadastre a mesma `DISCORD_REDIRECT_URI` na aplicação do [Discord Developer Portal](https://discord.com/developers/applications). Configure o health check do Railway para `/api/status`; ele retorna HTTP 200 sem exigir login.
5. Mantenha **uma única réplica**: o processo hospeda o bot Discord junto com o painel e usa SQLite, então múltiplas réplicas podem duplicar eventos do bot e disputar gravações.

Não envie o `.env` ao repositório. Configure segredos diretamente nas variáveis do serviço Railway. Consulte a documentação oficial de [Volumes](https://docs.railway.com/volumes) para criar e montar o armazenamento persistente.

O painel não inicia na Railway sem um Volume conectado ao serviço. Isso evita que cargos, permissões e demais dados sejam gravados no disco temporário e desapareçam após um redeploy.

## Segurança e operação

- O OAuth confere a associação ao servidor e os cargos em cada requisição protegida; a permissão `site.access` controla a entrada no painel.
- `SITE_OWNER_ROLE_ID` é aplicado no servidor como proprietário, mesmo que haja um override antigo desse cargo no banco. Mantenha esse ID somente no `.env` local e conceda-o apenas a um cargo controlado por administradores confiáveis.
- Em **Equipe → Cargos e permissões**, um staff autorizado pode cadastrar cargos pelo ID do Discord, permitir ou revogar a entrada no painel e selecionar as áreas disponíveis. A lista inclui cargos configurados no ambiente e no banco.
- A página pública `/elenco` apresenta somente os perfis publicados e vinculados a membros reais do servidor. Em **Equipe → Gerenciar elenco**, cargos com `roster.manage` podem organizar categorias, ordem, nome/função, biografia e redes sociais; IDs são confirmados no servidor antes de salvar. Avatares, banners pessoais, nomes, cargos e status vêm do Discord e usam cache curto em memória. A música aceita uma URL direta HTTPS de áudio compatível (sem reprodução automática), e capas/redes sociais também exigem HTTPS. A remoção de categoria preserva os perfis e os move para “Sem categoria”.
- Em **Administração → Canais**, configure o canal do elenco público. O bot mantém uma única mensagem Components V2 com o ícone do servidor, o banner `public/roster-banner.png`, categorias e integrantes, botão para `/elenco` e menções sem notificação; alterações de perfis/categorias editam a mensagem existente. O bot precisa de Ver Canal, Ler Histórico e Enviar Mensagens.
- `appeals.manage` controla a fila e as decisões; `appeals.assign` permite atribuir casos à equipe, `appeals.notes` protege notas internas e `appeals.reverse` libera reversões assistidas. Cargos existentes com `settings.manage` herdam todas essas permissões.
- Na edição de cargos, as permissões de salas podem ser concedidas separadamente: `streams.view` lista salas/participantes no painel; `streams.create` libera a criação; `streams.manage` permite entrar como administrador; `streams.moderate` permite remover participantes e encerrar salas; `streams.settings` altera limites e ativa/desativa o sistema. As ações são verificadas no backend. Cargos antigos com `settings.manage` herdam todas essas permissões para manter o acesso existente; `streams.manage` também inclui moderação, e criar/moderar/configurar implica poder visualizar as salas.
- Permissões e hierarquia são aplicadas no backend: não é possível conceder permissões que o operador não possui nem atribuir nível igual ou superior ao próprio. Cargos gerenciados por integrações e o cargo proprietário não podem ser reconfigurados.
- A atualização do banco preserva a entrada dos cargos já cadastrados; ela pode ser revogada desmarcando **Entrar no painel**.
- Todas as ações de moderação pelo painel e por slash commands passam pelo mesmo serviço, com responsável, alvo, motivo e horário persistidos.
- Cada caso aceita um link HTTP(S) de evidência e pode ser consultado em `/case`. Membros podem entrar em `/appeal` com a conta Discord, contestar uma punição e anexar até 5 imagens/vídeos privados (25 MB por arquivo, 50 MB no total). A equipe pode atribuir casos, registrar notas privadas e acompanhar o SLA de 30 minutos, tempo médio e decisões dos últimos 30 dias. Decisões são auditadas e enviadas por DM; aceitar não executa uma reversão automaticamente. Com `appeals.reverse` e a permissão de moderação correspondente, banimentos, timeouts e advertências podem ser revertidos após confirmação explícita; expulsões exigem retorno por convite.
- Membros do servidor podem abrir atendimentos confidenciais em `/report` ou pelo comando `/report`, pesquisar e selecionar o membro relacionado, anexar imagens/vídeos e conversar com a equipe no próprio site. São aceitos até 5 arquivos por mensagem, 25 MB por arquivo e 50 MB no total; os arquivos ficam privados no Volume persistente. Cargos com `reports.manage` acompanham a fila, respondem, encerram e reabrem atendimentos em **Atendimento de denúncias**; mensagens e decisões são auditadas.
- Perfis de membros exibem cargos, presença disponível, punições, evidências, observações internas e eventos de entrada/saída. **Atividade da equipe** reúne volume de ações, tickets aguardando staff e tempo médio até a primeira resposta.
- **Suporte → Fila da equipe** agrega tickets aguardando staff, apelações pendentes e denúncias aguardando resposta. As categorias são filtradas pelas permissões do usuário no backend e os casos vencidos pelo SLA aparecem primeiro; abrir um item leva à conversa correspondente.
- A busca do cabeçalho pesquisa membros, casos de moderação, tickets, apelações, denúncias, eventos e páginas acessíveis. `Ctrl+K` (ou `⌘K`) abre o campo; resultados sensíveis só são consultados quando o cargo possui a permissão necessária.
- Sessões são armazenadas no SQLite e protegidas com cookie HTTP-only/SameSite, regeneração após login e validação CSRF em requisições mutáveis.
- As rotas internas do bot exigem `BOT_API_KEY`; os segredos nunca são enviados ao navegador.
- O bot publica comandos slash no servidor configurado. Ações no Discord e no site alimentam a mesma auditoria, incluindo alterações de cargos, entradas/saídas e tickets.
- As configurações de automação são persistidas no SQLite por servidor, com responsável e data da última alteração. O painel permite configurar boas-vindas, despedidas, logs de entrada/saída, cargo automático seguro, limites de spam, mensagens repetidas, excesso de menções, proteção anti-raid, alertas de tickets sem resposta, honeypot, prévias e anúncios agendados; reiniciar o processo não apaga as configurações nem a agenda.
- Anti-raid é desativado por padrão. Pode alertar a equipe quando várias contas entram em uma janela curta; opcionalmente, o bot eleva temporariamente o nível de verificação do servidor e restaura o nível anterior após 10 minutos. Essa contenção opcional exige a permissão Discord **Gerenciar Servidor** para o bot.
- O bot alerta o canal de logs sobre novas apelações e denúncias, tickets sem resposta, início/fim da contenção anti-raid e desconexões/reconexões do gateway. A indisponibilidade total do processo não pode gerar aviso pelo próprio bot.
- Staff com `streams.create` pode agendar salas em **Transmissões** para até 90 dias no futuro. No horário, o bot publica automaticamente uma sala pública; a ocupação aparece na mesma lista de transmissões.
- Timeouts programados expiram automaticamente pelo Discord. O evento de encerramento é registrado; remoções feitas fora dos fluxos do painel/bot também são identificadas no histórico.
- Use `{user}`, `{username}` e `{server}` nas mensagens de entrada/saída. Boas-vindas podem mencionar somente o membro que entrou; despedidas e anúncios agendados não disparam menções.
- O honeypot usa por padrão o canal `1524599771149504562`. Ao iniciar o bot, a mensagem anterior publicada pelo próprio bot é removida e substituída. Uma mensagem de usuário nesse canal aplica timeout de três dias, registrado na auditoria, e apaga as mensagens daquele autor dos últimos sete dias; o aviso do próprio honeypot é preservado e bots são ignorados. O bot precisa do intent **Guild Messages** ativo no código e das permissões **Ver Canal**, **Ler Histórico de Mensagens**, **Enviar Mensagens**, **Gerenciar Mensagens** e **Moderar Membros**.
- O cargo automático só aceita cargos não gerenciados, editáveis pelo bot e sem permissões administrativas/sensíveis. O anti-spam permite configurar quantidade e janela de mensagens e aplica timeout auditado; cargos staff configurados e administradores são excluídos.
- Anúncios agendados são processados a cada 30 segundos, limitados a 90 dias e armazenados com status de envio. Se o processo cair durante o envio, o registro é marcado como falho na próxima inicialização para evitar reenvios duplicados automáticos.
- Usuários podem abrir e acompanhar conversas privadas em `/ticket` ou pelo comando `/ticket-portal`; `/ticket-open` também aceita assunto, categoria, prioridade e detalhes. Cada atendimento continua sincronizado com um canal Discord privado, e membros podem responder tanto no portal quanto no canal.
- O portal e o painel staff permitem anexar arquivos às mensagens e à abertura do ticket, inclusive sem texto em uma resposta. São aceitos até 5 arquivos por envio (25 MB por arquivo, 50 MB no total): imagens, vídeos, PDF, TXT, CSV, DOC/DOCX, XLS/XLSX, PPT/PPTX e RTF. O backend valida tipo e assinatura, guarda cópias privadas no Volume persistente e restringe o acesso ao autor do ticket ou à equipe com `tickets.manage`; os anexos são removidos junto à expiração da transcrição.
- Em **Tickets → Categorias e respostas**, staff autorizado define categorias, prazo de resposta (SLA), cargos que recebem cada categoria, retenção de transcrições e respostas prontas. A fila permite filtrar, assumir, priorizar, alterar o estado, responder, adicionar notas internas, encerrar e baixar a transcrição.
- O bot alerta a equipe quando um atendimento ultrapassa o SLA da categoria. As conversas podem aguardar a equipe ou o membro; ao encerrar, uma transcrição é persistida e o membro pode avaliar o suporte. A cópia no painel expira conforme a retenção configurada, sem apagar os metadados do atendimento; o canal original segue as permissões e a retenção do próprio Discord.
- Opcionalmente, configure uma categoria Discord existente em Administração → Canais e logs. O bot precisa da permissão **Gerenciar Canais**; os cargos encaminhados precisam de `tickets.manage`. As operações do painel e do Discord gravam no mesmo banco e na auditoria.
- Os comandos `/ticket-close`, `/ticket-status` e `/ticket-add` permitem à equipe encerrar, atualizar o estado e adicionar participantes; `/case` e `/modlogs` consultam registros persistidos.
- O Painel administrativo separa visão geral, canais/logs, automações, integração do bot e segurança. Os canais disponíveis são carregados do Discord e validados no servidor; a exportação CSV da auditoria aceita intervalos de até 90 dias.
- **Sistema → Saúde do sistema** mostra integridade SQLite, tamanho do banco/WAL, latência do gateway, permissões essenciais do bot, tarefas vencidas/falhas e checkpoints de backup/restauração. O `/api/status` continua sendo o health check público do Railway; detalhes operacionais exigem `settings.manage`.
- Em **Operações avançadas**, exporte um backup JSON por servidor (limite de 20 MB) ou valide e restaure um arquivo NineX. A validação testa uma restauração isolada numa cópia temporária do SQLite. A restauração real mescla registros ausentes numa transação, não substitui nem apaga registros atuais, e rejeita outro servidor/formato. Arquivos binários de anexos/mídia, sessões e tokens de webhook não são incluídos; mantenha cópias desses arquivos e do Volume de acordo com sua política de retenção.

O endpoint interno `POST /internal/moderation` exige `Authorization: Bearer <BOT_API_KEY>` e valida novamente os cargos e a hierarquia do responsável. Execute `npm.cmd test` para verificar os controles de permissão e os fluxos auditados. Para os fluxos de navegador, execute `npm.cmd exec -- playwright install chromium` uma vez e depois `npm.cmd run test:e2e`.
