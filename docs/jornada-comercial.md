# Jornada comercial por oportunidade

Entrega em rascunho sobre #50 → #51 → #52. Main conferida em 29/11/2026: `383db746`. Nenhuma migração remota, merge ou publicação desta entrega está autorizada. Não alterar registros reais, e-mail ou transmissão experimental.

## Decisões aprovadas

- Empresa conserva dados cadastrais, contatos e pesquisa; oportunidade tem negociação, etapa, situação, responsável, diagnóstico e próxima atividade independentes.
- Uma negociação legada por empresa, sem separar o histórico por inferência. IDs, documentos, versões, valores e autoria anteriores permanecem. Ganho antigo não comprova contrato formalizado.
- Projeto é opcional na formalização: criar, vincular existente ou continuar sem projeto. Previsões financeiras exigem confirmação, sem baixa/cobrança/envio automáticos.
- Contratação concluída permanece fechada. Novo contato cria outra oportunidade vinculada à anterior; pausadas/recusadas podem ser retomadas com contexto breve.
- Etapas orientam, não obrigam sequência ou preenchimento de avaliação. Score mantém sete critérios e 0–15; desconhecido não vira zero. Fechado é exceção protegida: exige formalização administrativa.

## Modelo e compatibilidade

`20261129010000_oportunidades_comerciais.sql` cria oportunidades, diagnóstico por oportunidade e histórico. Acrescenta referências aos registros existentes sem mover IDs nem reescrever versões. O preenchimento técnico suspende apenas os gatilhos de usuário que estavam ativos e restaura seu estado, evitando revisão/auditoria fictícias na migração. Não cria acontecimentos retroativos.

Comandos antigos de empresa continuam operando a oportunidade padrão/legada. Nunca escolhem a mais recente. Comandos novos usam ID de oportunidade, revisão esperada e operação idempotente; estado, ação e auditoria são transacionais. Contexto interno liga registros filhos à negociação e impede que uma ação independente modifique o funil/acompanhemento legado da empresa. Vínculos entre empresas/espaços/oportunidades distintas são recusados no servidor.

O registro de empresa permanece compartilhado. Alterar contato ou endereço não duplica a empresa nem cria outra negociação. Responsáveis antigos sem ID são conservados como texto, sem associação por nome. Vínculo desativado permanece legível, mas não recebe nova atribuição.

## Validação e recuperação

Somente contêiner local `supabase_db_decifaz-hub-e2e`; não reinicializar uma pilha usada por prévia. `node scripts/opportunity-local-migrations.mjs 20261129010000` aplica apenas a migração indicada, sem reset. `node scripts/local-validation.mjs opportunities-real.spec.mjs --workers=1` cobre legado, duas negociações, uma empresa já ganha, reenvio, concorrência, retomada, auditoria, atividade/follow-up, RLS, isolamento e desativação.

Publicação futura: expansão de oportunidades → frontend compatível da jornada → formalização/documentos/financeiro. Conferir inventário remoto por leitura e dry-run exclusivo a cada fase. Recuperação do frontend mantém expansão, referências e auditoria; os comandos antigos continuam apontando ao legado, sem mesclar novas oportunidades. Não excluir oportunidades, revogar histórico nem restaurar JSONs financeiros brutos. Matriz de transições, migrações seguintes e evidências são completadas na pilha integrada antes da revisão.
# Mesa contextual (segunda entrega)

`20261129020000` acrescenta os comandos de diagnóstico, reunião e proposta com
controle da revisão da oportunidade e recibo de idempotência. Cada empresa pode
ter negociações independentes. O cadastro inicial pede apenas empresa e nome da
negociação; etapa e situação não exigem percorrer um roteiro obrigatório.

As abas mantêm seus painéis e rascunhos montados. O diagnóstico resumido não exige
score; classificação definitiva continua exigindo os sete critérios. Reuniões
reutilizam roteiro, apresentação limpa e acompanhamento transacional existentes.
Novo agendamento exige horário de Fortaleza; horários antigos não são inventados.

Propostas usam a mesma série e as mesmas versões existentes. Comercial envia
apenas escopo; valores e condições permanecem no servidor. Aceite exige
Administração e abre formalização, sem marcar a empresa como ganha nem abrir
projeto automaticamente. A nova mesa fica desligada por espaço até a integração
da formalização. `hub_private.journey_settings` não é gravável pelo aplicativo.

Validação local: `node scripts/local-validation.mjs opportunities-real.spec.mjs
opportunity-journey-real.spec.mjs opportunity-desk-real.spec.mjs`. Os cenários
cobrem legado, negociações simultâneas, conflitos, idempotência, diagnóstico sem
score, reunião/ata única, acompanhamento, preço protegido, aceite administrativo,
isolamento e navegação móvel. Produção não foi alterada.

