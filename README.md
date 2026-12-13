<<<<<<< HEAD
# NineX — Moderação Discord

Painel web em português com Discord OAuth2, bot Discord, permissões baseadas em cargos, ações de moderação auditadas e banco SQLite persistente. O bot e o painel usam o mesmo serviço de moderação.

O arquivo de marca exibido no login e no painel é `public/ninex-logo.png`.

## Requisitos

- Node.js 20 ou superior.
- Uma aplicação e um bot no [Discord Developer Portal](https://discord.com/developers/applications).
- O bot convidado ao servidor com os escopos `bot` e `applications.commands`, intents privilegiados **Server Members Intent** e **Presence Intent** ativos e permissões de visualizar membros, gerenciar canais, consultar o registro de auditoria, banir, expulsar, moderar timeout e enviar mensagens nos canais de logs/boas-vindas.

## Configuração

1. No PowerShell do Windows, execute `npm.cmd install` (em outros terminais, `npm install`).
2. No PowerShell, copie `.env.example` para `.env` com `Copy-Item .env.example .env` e preencha as credenciais da aplicação Discord, o token do bot e o ID do servidor.
3. Configure `DISCORD_REDIRECT_URI` como URL de redirecionamento OAuth2 no Developer Portal. O escopo `identify` é suficiente: o painel verifica o vínculo e os cargos consultando o servidor com o bot.
4. Configure `SITE_OWNER_ROLE_ID` com o ID do cargo que será proprietário da NineX. Esse cargo recebe acesso total e o maior nível hierárquico no backend. Os cargos staff podem ser configurados por `STAFF_ROLE_PERMISSIONS` ou pela página **Equipe → Cargos e permissões**.
5. Gere valores aleatórios e independentes de pelo menos 32 caracteres para `SESSION_SECRET` e `BOT_API_KEY`; nunca publique `.env`.
6. Inicie com `npm.cmd start` e abra `PUBLIC_URL`.

Para produção, use HTTPS, defina `NODE_ENV=production`, configure `PUBLIC_URL` e `DISCORD_REDIRECT_URI` com a mesma origem HTTPS e mantenha `.env` fora do controle de versão. SQLite guarda sessões, punições, notas internas, tickets e auditoria em `DATABASE_PATH`.

## Deploy no Railway

1. Envie o projeto para um repositório GitHub e crie um projeto Railway usando esse repositório. O Railway detecta o `package.json`; use `npm start` como comando de inicialização. O servidor já escuta a porta fornecida pela variável `PORT`.
2. Adicione um **Volume** ao serviço e monte-o em `/data`. O banco usa automaticamente `RAILWAY_VOLUME_MOUNT_PATH` e grava `moderation.sqlite` nesse volume. Se preferir, defina `DATABASE_PATH=/data/moderation.sqlite`.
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

## Segurança e operação

- O OAuth confere a associação ao servidor e os cargos em cada requisição protegida; a permissão `site.access` controla a entrada no painel.
- `SITE_OWNER_ROLE_ID` é aplicado no servidor como proprietário, mesmo que haja um override antigo desse cargo no banco. Mantenha esse ID somente no `.env` local e conceda-o apenas a um cargo controlado por administradores confiáveis.
- Em **Equipe → Cargos e permissões**, um staff autorizado pode cadastrar cargos pelo ID do Discord, permitir ou revogar a entrada no painel e selecionar as áreas disponíveis. A lista inclui cargos configurados no ambiente e no banco.
- Permissões e hierarquia são aplicadas no backend: não é possível conceder permissões que o operador não possui nem atribuir nível igual ou superior ao próprio. Cargos gerenciados por integrações e o cargo proprietário não podem ser reconfigurados.
- A atualização do banco preserva a entrada dos cargos já cadastrados; ela pode ser revogada desmarcando **Entrar no painel**.
- Todas as ações de moderação pelo painel e por slash commands passam pelo mesmo serviço, com responsável, alvo, motivo e horário persistidos.
- Sessões são armazenadas no SQLite e protegidas com cookie HTTP-only/SameSite, regeneração após login e validação CSRF em requisições mutáveis.
- As rotas internas do bot exigem `BOT_API_KEY`; os segredos nunca são enviados ao navegador.
- O bot publica comandos slash no servidor configurado. Ações no Discord e no site alimentam a mesma auditoria, incluindo alterações de cargos, entradas/saídas e tickets.
- As configurações de automação são persistidas no SQLite por servidor, com responsável e data da última alteração. O painel permite configurar boas-vindas, despedidas, logs de entrada/saída, cargo automático seguro, limites anti-spam, honeypot, prévias e anúncios agendados; reiniciar o processo não apaga as configurações nem a agenda.
- Use `{user}`, `{username}` e `{server}` nas mensagens de entrada/saída. Boas-vindas podem mencionar somente o membro que entrou; despedidas e anúncios agendados não disparam menções.
- O honeypot usa por padrão o canal `1524599771149504562`. Ao iniciar o bot, a mensagem anterior publicada pelo próprio bot é removida e substituída. Uma mensagem de usuário nesse canal aplica timeout de três dias, registrado na auditoria, e apaga as mensagens daquele autor dos últimos sete dias; o aviso do próprio honeypot é preservado e bots são ignorados. O bot precisa do intent **Guild Messages** ativo no código e das permissões **Ver Canal**, **Ler Histórico de Mensagens**, **Enviar Mensagens**, **Gerenciar Mensagens** e **Moderar Membros**.
- O cargo automático só aceita cargos não gerenciados, editáveis pelo bot e sem permissões administrativas/sensíveis. O anti-spam permite configurar quantidade e janela de mensagens e aplica timeout auditado; cargos staff configurados e administradores são excluídos.
- Anúncios agendados são processados a cada 30 segundos, limitados a 90 dias e armazenados com status de envio. Se o processo cair durante o envio, o registro é marcado como falho na próxima inicialização para evitar reenvios duplicados automáticos.
- Usuários abrem tickets pelo comando `/ticket-open`; o bot cria um canal privado visível ao solicitante e à equipe autorizada. Staff pode assumir, encerrar, reabrir e consultar o histórico do canal no painel, ou encerrar pelo comando `/ticket-close`.
- Opcionalmente, configure uma categoria existente em Administração → Canais e logs. O bot precisa da permissão **Gerenciar Canais**; a equipe com `tickets.manage` recebe acesso aos canais privados criados.
- Os comandos `/case` e `/modlogs` consultam registros persistidos, e `/ticket-add` permite à equipe adicionar outro membro ao canal do atendimento.
- O Painel administrativo separa visão geral, canais/logs, automações, integração do bot e segurança. Os canais disponíveis são carregados do Discord e validados no servidor; a exportação CSV da auditoria aceita intervalos de até 90 dias.

O endpoint interno `POST /internal/moderation` exige `Authorization: Bearer <BOT_API_KEY>` e valida novamente os cargos e a hierarquia do responsável. Execute `npm.cmd test` para verificar os controles de permissão e os fluxos auditados.
=======
# NineX — Moderação Discord

Painel web em português com Discord OAuth2, bot Discord, permissões baseadas em cargos, ações de moderação auditadas e banco SQLite persistente. O bot e o painel usam o mesmo serviço de moderação.

O arquivo de marca exibido no login e no painel é `public/ninex-logo.png`.

## Requisitos

- Node.js 20 ou superior.
- Uma aplicação e um bot no [Discord Developer Portal](https://discord.com/developers/applications).
- O bot convidado ao servidor com os escopos `bot` e `applications.commands`, intents privilegiados **Server Members Intent** e **Presence Intent** ativos e permissões de visualizar membros, gerenciar canais, consultar o registro de auditoria, banir, expulsar, moderar timeout e enviar mensagens nos canais de logs/boas-vindas.

## Configuração

1. No PowerShell do Windows, execute `npm.cmd install` (em outros terminais, `npm install`).
2. No PowerShell, copie `.env.example` para `.env` com `Copy-Item .env.example .env` e preencha as credenciais da aplicação Discord, o token do bot e o ID do servidor.
3. Configure `DISCORD_REDIRECT_URI` como URL de redirecionamento OAuth2 no Developer Portal. O escopo `identify` é suficiente: o painel verifica o vínculo e os cargos consultando o servidor com o bot.
4. Configure `SITE_OWNER_ROLE_ID` com o ID do cargo que será proprietário da NineX. Esse cargo recebe acesso total e o maior nível hierárquico no backend. Os cargos staff podem ser configurados por `STAFF_ROLE_PERMISSIONS` ou pela página **Equipe → Cargos e permissões**.
5. Gere valores aleatórios e independentes de pelo menos 32 caracteres para `SESSION_SECRET` e `BOT_API_KEY`; nunca publique `.env`.
6. Inicie com `npm.cmd start` e abra `PUBLIC_URL`.

Para produção, use HTTPS, defina `NODE_ENV=production`, configure `PUBLIC_URL` e `DISCORD_REDIRECT_URI` com a mesma origem HTTPS e mantenha `.env` fora do controle de versão. SQLite guarda sessões, punições, notas internas, tickets e auditoria em `DATABASE_PATH`.

## Deploy no Railway

1. Envie o projeto para um repositório GitHub e crie um projeto Railway usando esse repositório. O Railway detecta o `package.json`; use `npm start` como comando de inicialização. O servidor já escuta a porta fornecida pela variável `PORT`.
2. Adicione um **Volume** ao serviço e monte-o em `/data`. O banco usa automaticamente `RAILWAY_VOLUME_MOUNT_PATH` e grava `moderation.sqlite` nesse volume. Se preferir, defina `DATABASE_PATH=/data/moderation.sqlite`.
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

## Segurança e operação

- O OAuth confere a associação ao servidor e os cargos em cada requisição protegida; a permissão `site.access` controla a entrada no painel.
- `SITE_OWNER_ROLE_ID` é aplicado no servidor como proprietário, mesmo que haja um override antigo desse cargo no banco. Mantenha esse ID somente no `.env` local e conceda-o apenas a um cargo controlado por administradores confiáveis.
- Em **Equipe → Cargos e permissões**, um staff autorizado pode cadastrar cargos pelo ID do Discord, permitir ou revogar a entrada no painel e selecionar as áreas disponíveis. A lista inclui cargos configurados no ambiente e no banco.
- Permissões e hierarquia são aplicadas no backend: não é possível conceder permissões que o operador não possui nem atribuir nível igual ou superior ao próprio. Cargos gerenciados por integrações e o cargo proprietário não podem ser reconfigurados.
- A atualização do banco preserva a entrada dos cargos já cadastrados; ela pode ser revogada desmarcando **Entrar no painel**.
- Todas as ações de moderação pelo painel e por slash commands passam pelo mesmo serviço, com responsável, alvo, motivo e horário persistidos.
- Sessões são armazenadas no SQLite e protegidas com cookie HTTP-only/SameSite, regeneração após login e validação CSRF em requisições mutáveis.
- As rotas internas do bot exigem `BOT_API_KEY`; os segredos nunca são enviados ao navegador.
- O bot publica comandos slash no servidor configurado. Ações no Discord e no site alimentam a mesma auditoria, incluindo alterações de cargos, entradas/saídas e tickets.
- As configurações de automação são persistidas no SQLite por servidor, com responsável e data da última alteração. O painel permite configurar boas-vindas, despedidas, logs de entrada/saída, cargo automático seguro, limites anti-spam, honeypot, prévias e anúncios agendados; reiniciar o processo não apaga as configurações nem a agenda.
- Use `{user}`, `{username}` e `{server}` nas mensagens de entrada/saída. Boas-vindas podem mencionar somente o membro que entrou; despedidas e anúncios agendados não disparam menções.
- O honeypot usa por padrão o canal `1524599771149504562`. Ao iniciar o bot, a mensagem anterior publicada pelo próprio bot é removida e substituída. Uma mensagem de usuário nesse canal aplica timeout de três dias, registrado na auditoria, e apaga as mensagens daquele autor dos últimos sete dias; o aviso do próprio honeypot é preservado e bots são ignorados. O bot precisa do intent **Guild Messages** ativo no código e das permissões **Ver Canal**, **Ler Histórico de Mensagens**, **Enviar Mensagens**, **Gerenciar Mensagens** e **Moderar Membros**.
- O cargo automático só aceita cargos não gerenciados, editáveis pelo bot e sem permissões administrativas/sensíveis. O anti-spam permite configurar quantidade e janela de mensagens e aplica timeout auditado; cargos staff configurados e administradores são excluídos.
- Anúncios agendados são processados a cada 30 segundos, limitados a 90 dias e armazenados com status de envio. Se o processo cair durante o envio, o registro é marcado como falho na próxima inicialização para evitar reenvios duplicados automáticos.
- Usuários abrem tickets pelo comando `/ticket-open`; o bot cria um canal privado visível ao solicitante e à equipe autorizada. Staff pode assumir, encerrar, reabrir e consultar o histórico do canal no painel, ou encerrar pelo comando `/ticket-close`.
- Opcionalmente, configure uma categoria existente em Administração → Canais e logs. O bot precisa da permissão **Gerenciar Canais**; a equipe com `tickets.manage` recebe acesso aos canais privados criados.
- Os comandos `/case` e `/modlogs` consultam registros persistidos, e `/ticket-add` permite à equipe adicionar outro membro ao canal do atendimento.
- O Painel administrativo separa visão geral, canais/logs, automações, integração do bot e segurança. Os canais disponíveis são carregados do Discord e validados no servidor; a exportação CSV da auditoria aceita intervalos de até 90 dias.

O endpoint interno `POST /internal/moderation` exige `Authorization: Bearer <BOT_API_KEY>` e valida novamente os cargos e a hierarquia do responsável. Execute `npm.cmd test` para verificar os controles de permissão e os fluxos auditados.
>>>>>>> 606e03e7cddefcfc0440621d6180f339143cf952
