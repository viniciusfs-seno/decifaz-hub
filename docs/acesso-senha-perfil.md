# Acesso por senha e perfil de trabalho

Publicação do #57 concluída em 05/12/2026, candidato `3a23c283a5406bb6b2142257777c5560dfe715c3`, merge `78b18dfc8cc4900afaa05479b7dc1ee355153960`. Domínio oficial: https://hub.decifaz.com.br/, deployment `dpl_Fnj5xUc2rDqhgfeZR4iV2JUDtQBs`, READY e SHA conferidos. Migrações `20261204010000` e `20261204020000` aplicadas; exigência de senha/perfil ativada após a publicação compatível.

Conferência de publicação: 57 tabelas anteriores preservadas por contagem/digest privado; fotos privadas, RPCs protegidas, valores financeiros protegidos, geração interna ativa e e-mail de avisos desligado. SMTP preservado; cinco templates, redirects e cadastro público desligado verificados. Único canário de recuperação autorizado chegou à Caixa de entrada; link não consumido e senha não alterada. Endpoints de convite, espaços e cadastro negaram requisições sem sessão (401). A chave da Edge é somente de envio; não ampliamos permissões para consultar recursos administrativos do provedor. Nenhuma identidade foi simulada nem foram criados dados de teste em produção.

CI do candidato: [Interface](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/47499564259), [Supabase, Auth e navegador](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/47499564337). Testes autenticados e alterações foram feitos no ambiente isolado; smoke de produção conferiu a tela de senha e as fronteiras anônimas.

## Como funciona

Administração → Equipe → Convites continua sendo a única entrada de novos integrantes. O administrador escolhe e-mail e papéis explícitos. A Edge resolve o destinatário pelo convite autorizado, sem aceitar um endereço arbitrário do navegador.

Quem ainda não tem senha confirma o acesso, escolhe uma senha de pelo menos 12 caracteres e completa o cadastro. Quem já tem senha entra normalmente. Não existe tela de registro público. O convite exige **aceite explícito**: preparar a conta não cria vínculo. Revogação, expiração, autor sem autorização e membro desativado continuam protegidos.

Integrantes existentes também completam o cadastro após a ativação, sem trocar UUID, papéis ou vínculos. Quem só usava link escolhe **Esqueci minha senha ou é meu primeiro acesso**. O cadastro tem três passos: foto e nome completo; telefone e UF/município/regiões de atuação; conferência. Endereço profissional/referência é opcional, sem exigir residência. Não foram acrescentados CPF, nascimento ou documentos pessoais: não são necessários à prospecção.

Contas antigas que já possuem senha mas ainda não confirmaram e-mail recebem confirmação por convite e definição de senha, preservando o UUID. Não recebem apenas a orientação de login, que o Auth recusaria por e-mail não confirmado.

**Meu cadastro** permite atualizar os próprios dados. Administração consulta contato e atuação em Equipe. O nome de exibição escolhido no espaço continua prioritário; nome completo é fallback. Nunca associar usuários por semelhança de nome.

## Segurança e dados

- Perfil privado, sem acesso direto pelo app. RPC própria para leitura/salvamento, revisão esperada e conflito explícito. A auditoria registra ator, usuário, revisão, operação e data na mesma transação, sem copiar telefone, endereço, foto ou credenciais.
- `hub_team_profiles(w)` exige Administração ativa do espaço. O perfil é global da conta e pode ser consultado pelos administradores dos espaços de que ela participa; o formulário informa isso antes de salvar.
- Bucket `hub-profile-photos` privado, JPEG/PNG/WebP até 5 MB. Navegador recorta para 512×512 e reencoda JPEG sem metadados. URLs assinadas curtas. Isso não valida documentalmente a identidade. Fotos substituídas permanecem privadas; limpeza/retentividade futura exige política própria.
- `account_settings.enforced=false` é apenas a expansão compatível. Após ativar, `hub_can` exige perfil completo e AMR `password` no servidor, protegendo RLS, views e RPCs. Aceite de convite também exige preparação. Sessões antigas por link não satisfazem esse requisito.
- Desativação continua valendo com sessão aberta. Perfil não altera papéis nem reativa vínculos. Troca de conta invalida a resposta anterior antes da renderização; rascunhos ficam em memória.
- Tokens são removidos da URL antes da verificação explícita. Convite e recuperação usam fragmento, não query com credenciais. Não registrar tokens, corpos Auth ou cabeçalhos em logs/analytics/capturas. Links antigos de login são recusados.
- Trocar senha encerra sessões de refresh de outros dispositivos; JWT já emitido pode valer até expirar. Não há promessa de revogação instantânea de todo JWT.

## E-mails

Renderer compartilhado em `supabase/functions/_shared/brand-email.mjs`: tabelas e CSS inline, azul `#3a4a6f`, laranja `#ff6a13`, português e uma ação principal. Arial é fallback intencional em clientes sem fontes web; portal mantém Poppins/Inter. Exceções limitadas a esses arquivos estão versionadas em `.impeccable/config.json`.

`node scripts/generate-auth-emails.mjs` reproduz os cinco templates em `supabase/templates`: convite, recuperação, confirmação de novo e-mail, senha alterada e orientação por senha no lugar do magic link. Templates não contêm destinatários nem credenciais reais.

Edge **hub-auth-invite** usa Resend existente quando configurada privadamente. `generateLink` sozinho não envia mensagem. O servidor confere novamente o convite antes do envio; intervalo mínimo de 60 s por convite. **accepted** significa aceitação pelo provedor, não chegada à caixa de entrada. Timeout/5xx são incertos; reenvio pode produzir outra mensagem, sem garantia de exatamente uma vez. Desativar rastreamento de links Auth no provedor.

Recuperação e notificações de segurança usam SMTP Supabase com templates versionados. O layout atende também novos envelopes de avisos; envelopes antigos continuam imutáveis. **E-mail de avisos permanece desligado**, separado do correio transacional de acesso.

Referências oficiais: [senha](https://supabase.com/docs/guides/auth/passwords), [templates Auth](https://supabase.com/docs/guides/auth/auth-email-templates), [templates locais/notificações](https://supabase.com/docs/guides/local-development/customizing-email-templates).

## Validação

```sh
npm ci
npm run check
npm test
npm run build
npx --yes deno check --no-lock supabase/functions/hub-auth-invite/index.ts
node scripts/start-local-stack.mjs
node scripts/local-validation.mjs account-access-real.spec.mjs auth-edge-real.spec.mjs auth-email-visual.spec.mjs --workers=1
node scripts/local-validation.mjs invite-auth-real.spec.mjs invites-real.spec.mjs shared-real.spec.mjs --workers=1
```

Somente contas `@example.invalid`, Supabase local e Mailpit. A suíte de perfil ativa a exigência temporariamente e desativa em `finally`: não executar em paralelo à suíte legada no mesmo banco. CI usa job com banco próprio. Não resetar banco de prévia compartilhada.

`password-auth.mjs` sobe GoTrue isolado com signup desligado e templates locais. Credenciais ficam em memória/ambiente de processo, nunca argv/log. Nenhuma requisição ao domínio real. Cobertura: senha inicial por convite, recuperação SMTP/Mailpit, aceite explícito, vínculo preservado, API bloqueada sem perfil ou sessão por senha, foto privada, conflito, isolamento e desativação. Capturas fictícias em `.validation/account-captures`, artifact `acesso-senha-perfil`; harness Impeccable em `.impeccable/review`.

`auth-edge-real.spec.mjs` executa a entrada real da Edge em Deno, numa porta aleatória de loopback e com ambiente de correio Mailpit. Prova sessão obrigatória, origem permitida, papel administrativo, recusa de destinatário arbitrário, envio aceito, intervalo e revogação. O processo termina ao fechar o stdin do teste. Não publica função nem usa SMTP remoto.

Revisão de Chromium não equivale a teste de Outlook/Gmail ou entrega externa. Resultados e SHA/checks finais ficam no PR. Não apresentar validação local como CI aprovado.

## Publicação e recuperação

| Ordem | Artefato / ação | Verificação | Recuperação |
|---|---|---|---|
| 0 | Candidato, CI, backup e deployment anterior; DNS e HTTPS | Domínio canônico com certificado válido | Manter produção atual |
| 1 | Dry-run exclusivo; migrações `20261204010000` e `20261204020000` | Só as duas migrações; `enforced=false`; vínculos/papéis/revisões intactos; fotos privadas | Manter expansão e frontend anterior; não apagar perfis |
| 2 | Edge `hub-auth-invite`, configuração privada, templates, redirects; signup desligado | Sandbox e recuperação aprovados; remetente/limites conferidos | Desligar mailer de convite; manter recuperação por senha e convites |
| 3 | Frontend com `VITE_HUB_CANONICAL_URL=https://hub.decifaz.com.br/` | READY, SHA correto, login/perfil/aceite | Antes da restrição, avaliar frontend anterior; nunca reabrir signup |
| 4 | Ativar `hub_private.account_settings.enforced=true` administrativamente | Conta existente prepara senha/perfil; API/Edge negam OTP/incompleto/desativado | Frontend e Edge compatíveis com senha; preservar restrição, sem restaurar magic links |

`config.toml` local não atualiza Auth hospedado. No Supabase: Site URL canônica, redirects explícitos, signup desligado, mínimo 12, templates e notificação de senha alterada. Preservar SMTP/remetente/limites já homologados. Migração não altera SMTP. Não misturar migrações de outras branches.

Importante: desligar **cadastro público global**, mantendo o provedor **e-mail/senha habilitado**. No config local: `auth.enable_signup=false`, mas `auth.email.enabled=true`. O alias antigo `auth.email.enable_signup` também controla o provedor e está depreciado no CLI 3; o CI comprovou que desabilitá-lo impede login. No Auth hospedado, preservar `external_email_enabled=true` e configurar `disable_signup=true`.

Antes da expansão, a interface reconhece apenas `PGRST202` que nomeia `hub_account_status` como RPC ausente. Mantém a sessão nos módulos já autorizados pelo banco e oculta Meu cadastro até existir a API. Recusas, problemas de rede, tabelas ausentes e outros erros não acionam essa compatibilidade. Depois da expansão, as restrições do banco continuam sendo a autoridade, inclusive se o cache da API ficar atrasado.

Os ensaios históricos que montam diretórios de migração usam `scripts/upgrade-config.mjs` para copiar a configuração **e os HTMLs públicos referenciados**. O CLI carrega esses templates até no dry-run de banco; copiar só o TOML provoca `DbConfigLoadError`. O helper não copia env nem segredos, não acrescenta migrações e não altera as verificações de exclusividade/preservação. Falhas mostram somente comando, estágio, código e saída sanitizados.

A troca de templates e frontend ocorre numa janela controlada: preparar os artefatos antes, concluir ambos antes de abrir novos convites ou ativar a exigência. Um frontend antigo não entende o novo retorno por fragmento; um frontend novo não deve ser anunciado com templates antigos. Usar somente o endereço canônico para a gestão de convites, conforme a origem permitida pela Edge. Recuperação após a restrição mantém o par frontend/templates de senha compatível.

Após todos os critérios das fases anteriores, a ativação administrativa é `update hub_private.account_settings set enforced=true where singleton;`. Conferir com `select enforced from hub_private.account_settings;`. Aplicada e conferida na publicação autorizada do #57. Após a ativação, não usar a desativação da exigência como rollback de frontend.

Variáveis privadas da Edge: `HUB_AUTH_MAIL_MODE=off|mailpit|resend`, `HUB_AUTH_PORTAL_URL`, `HUB_AUTH_MAIL_FROM`, `HUB_AUTH_MAILPIT_URL` somente local, `HUB_AUTH_REAL_SEND=approved`, `HUB_AUTH_RESEND_KEY`. Chave administrativa nativa da Edge nunca recebe prefixo VITE. Exemplo sanitizado em `supabase/functions/hub-auth-invite/.env.example`.

Antes do corte, provisionar o mailer privadamente e conferir recuperação dos integrantes existentes. Nenhum e-mail de teste real sem autorização específica. Não modificar cron, avisos internos, `HUB_NOTICE_MAIL_MODE` ou compartilhamento experimental. A publicação preservou registros e vínculos reais. Depois da restrição, o deployment acima é o primeiro artefato de recuperação compatível com senha, perfil e templates; não retornar ao frontend anterior de magic links.
