# Publicação comercial e manutenção de design — 29/11/2026

Vinícius autorizou integrar e publicar as entregas pendentes após validação. A pilha #50 → #55 foi integrada nessa ordem. Os PRs antigos #1 e #2, de outro escopo, não foram publicados nesta rodada.

| PR | Head validado | Merge em main | Migração exclusiva | Deployment READY confirmado |
|---|---|---|---|---|
| #50 | `330242d9d671f527812cdcab72b106fafe8fed47` | `39402b7acd60bdcf97ce90fa31332b1fba5728d7` | `20261125040000` | `dpl_811rZgnJEKFm4FbbwQ7gBa9VUkRb` |
| #51 | `45ef53e0bfb65ed3ac2843b8ed64b70f1a48392c` | `6529821b3e66b87417a32f0ea598d3e2ddd390c4` | `20261125050000` | `dpl_59NXMsu8iUm71qJP9Dzz5TG95wem` |
| #52 | `de3fe2e44356b96766cc04e54df89a58a0b8ac72` | `692dc7d9b998ee0b315fa6c0f0ed097b18601312` | `20261125060000` | `dpl_5qHXxaWMUhwRgKwqM6TK4XFvZJ7Y` |
| #53 | `db225532e7def332d49c28a533c54b0f9aa0d388` | `928a70dd7375c13f1ed9b12e9585d63e6b176030` | `20261129010000` | `dpl_8Q6zNeBhrfMJbFRzCFwmSFrSF6EJ` |
| #54 | `91289616deb9964c4f651c4820670cd48624adaa` | `b43ddf4dea7fc1b8a3762e93752e1caa352b61e1` | `20261129020000` | `dpl_CQXMitUfRnVofFBB8FNjjTMFVJvf` |
| #55 | `0f4fd1292c64154736d576ed4035d42851a1e4e7` | `36f6d85437693ff40e58a72dbd9992a4c82cbf2f` | `20261129030000` | `dpl_7U7zCKMtt7BzdSxHTdutRegVZjFP` |

Depois de cada merge, a base do próximo PR foi atualizada para main. Usou-se merge com preservação dos commits, sem reescrever branches. A árvore da nova main foi comparada à base anterior validada e era idêntica; o diff próprio e o head de cada candidato permaneceram iguais. Os checks dos heads foram reconferidos antes da integração. Não se reaproveitou evidência de código alterado.

## Banco e ativação

Cada dry-run apresentou somente a migração daquela fase. A aplicação precedeu o respectivo frontend. As comparações privadas conservaram contagens e digests de **todos os campos anteriores** em 34 tabelas antes da expansão e 37 nas fases seguintes; novas colunas foram verificadas separadamente. Não se retiraram campos antigos das comparações para mascarar mudanças. Avisos gerados pelo cron não são registros estáticos de negócio e ficam fora desse fingerprint; não foram excluídos.

Foram comparadas 24 funções e seus grants com o Supabase local homologado, normalizando apenas CRLF/LF nos hashes. RLS e grants das três tabelas de oportunidades foram conferidos. Mantida a revogação de leitura direta dos JSONs financeiros. Uma oportunidade padrão por empresa foi confirmada por agregado, sem publicar dados ou identificadores reais.

Após confirmar o frontend do #51, `commercial_enabled=true` foi ativado na configuração privada já existente. Após o frontend integrado do #55 e a conferência da expansão, a mesa foi ativada no único espaço existente. Não houve nova atribuição de papéis, regularização automática, cadastro fictício ou simulação de identidade em produção.

`generation_enabled=true`, `mail_enabled=false` e `sandbox_only=true` foram preservados. O cron `hub-notice-generation` continua em `* * * * *`. Não se criou um segundo agendador nem publicou nova Edge. Transmissão experimental e seus limites permanecem inalterados.

Amostra de observação por leitura: execução de 29/11 às 17:22 America/Fortaleza concluída, `error_code=null`; a próxima execução calculada naquele instante era 17:23. O cron continua executando a cada minuto, inclusive com o portal fechado. Esse horário é evidência da consulta, não promessa de horário futuro fixo.

## Evidências

- Candidato integrado: [interface](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46295098474), [Supabase/95 cenários/SQL/recuperação](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46295098537) e [prévia externa protegida](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46295098481), aprovados.
- Checks dos merges: Supabase [#50](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46298116642), [#51](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46298418968), [#52](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46298649073), [#53](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46298790792), [#54](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46298948861) e [#55](https://github.com/viniciusfs-seno/decifaz-hub/actions/runs/46299086869), todos aprovados; as interfaces dos seis merges também passaram.
- Smoke do domínio principal: HTTP 200, formulário de acesso disponível, configuração pública esperada e Edge sem sessão recusada. Nenhum login ou e-mail real foi solicitado. Jornadas autenticadas, duas sessões, desativação e mutações ficaram em local/CI com fixtures fictícias.
- A API administrativa de leitura não pode executar diretamente `hub_private.notice_access`. A recusa foi preservada; não se concederam privilégios extras. A autorização foi homologada em local/CI e a fonte/grants de produção foram comparados.

## Impeccable

Índice `.impeccable/design.json` sincronizado, com 29 cores verificadas e hash normalizado do documento. Hook instalado nas worktrees de trabalho pelo instalador oficial e configuração compartilhada habilitada. Scripts reproduzíveis e exceções específicas estão no Git; consentimento e manifestos locais continuam privados. Tipografia, cores e frontend não foram redesenhados.

O aviso informativo `design-md-sprawl` permanece: o documento detalhado é carregado como mapa. Não compactar sem revisar a proposta e obter concordância específica; isso não é bloqueio de publicação. Procedimento em [impeccable-configuracao.md](impeccable-configuracao.md).

## Recuperação

Priorizar frontend compatível com oportunidades, mantendo dados, documentos, contratos, previsões e auditoria. Se necessário, desativar a mesa pela configuração privada, sem remover novos ciclos; o frontend anterior opera somente o legado. Para recuperar avisos comerciais, primeiro desativar `commercial_enabled`, preservar cron/vencimentos financeiros e manter e-mail desligado. Nunca remover revogações financeiras ou apagar avisos/pagamentos para recuperar interface.

Os roteiros de [rotina comercial](publicacao-rotina-comercial.md) e [jornada](publicacao-jornada-comercial.md) continuam descrevendo as fases e limites. Este registro substitui suas notas históricas de publicação ainda não autorizada; novas evoluções fora desta pilha continuam dependendo de revisão.
