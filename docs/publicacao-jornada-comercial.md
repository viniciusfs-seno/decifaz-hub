# Publicação e recuperação da jornada comercial

**Publicado em 29/11/2026 após autorização.** Consulte o [registro de migrações, merges, deployments e ativação](publicacao-comercial-2026-11-29.md). O roteiro abaixo preserva a sequência de preparação e recuperação.

Base da pilha: #50 → #51 → #52, ainda em rascunho na conferência inicial.
As entregas desta rodada vêm depois: oportunidades → mesa contextual → formalização.
Preservar os PRs anteriores; não integrar trabalhos extras por conveniência.

| Fase | Artefato | Verificação para avançar | Recuperação |
|---|---|---|---|
| 0 | Integrar dependências aprovadas, conferir `main`, diff próprio e checks do SHA | Histórico remoto por leitura; e-mail desligado; backup e frontend anterior identificados | Não aplicar próximas fases com divergência |
| 1 | `20261129010000_oportunidades_comerciais.sql` | Uma oportunidade legada por empresa, filhos vinculados ao mesmo espaço; contagens/valores/revisões anteriores preservados; RPCs antigas funcionando | Frontend anterior, conservar expansão e auditorias |
| 2 | `20261129020000_jornada_comercial.sql` → frontend da mesa | Views sem JSON financeiro bruto; comandos e horário; `hub_journey_enabled=false` | Manter mesa desligada por espaço; frontend anterior |
| 3 | `20261129030000_formalizacao_comercial.sql` → frontend integrado | PDF privado, contrato/projeto/previsões atômicos, projeções financeiras com e sem projeto, scheduler existente e e-mail desligado | Conservar ledger, documentos e novas tabelas; não apagar previsões/contratos |
| 4 | Homologar e ativar o espaço explicitamente | Jornada completa em ambiente isolado; checks do SHA final; depois, autorização de publicação e ativação registrada | Desativar mesa, não desfazer transações de negócio nem revogar auditoria |

Depois de cada squash/merge futuro, atualizar a base do próximo PR. Se carregar
commits já integrados, reaplicar somente commits próprios e conferir diff, ancestry
e migrações. Preservar head remoto conferido; eventual reescrita com
`--force-with-lease` daquele head. Esperar os checks do **novo** candidato antes
de integrar. Não reutilizar check de outro SHA.

As três migrações são expansivas, mas cada uma é exclusiva. `supabase db push
--dry-run` deve apresentar somente a fase e dependências aprovadas ainda ausentes.
Não aplicar migrações de outro trabalho nem reaplicar versões já registradas.
Não exige nova Edge, SMTP, segredo ou serviço contratado. A Edge de espaços e a
transmissão experimental permanecem nos contratos publicados.

Ativação futura pelo caminho administrativo de banco, por UUID do espaço
verificado, sem e-mail/IDs reais no repositório:

```sql
-- Exemplo fictício, somente após homologação e autorização futura.
insert into hub_private.journey_settings(workspace_id,enabled)
values('00000000-0000-4000-8000-000000000001',true)
on conflict(workspace_id) do update set enabled=excluded.enabled;
```

Uma recuperação da interface com a mesa desligada preserva leitura/edição do
cadastro legado e todos os dados novos no banco. O frontend anterior **não opera**
as novas oportunidades nem reconstrói formalizações: use-o como recuperação
temporária, evite novas ações comerciais naquele espaço até restaurar a versão
compatível. Após ativar e produzir novos ciclos, prefira corrigir/recuperar o
frontend com views e oportunidades; nunca remova vínculos ou proteções financeiras.

Testes reproduzíveis:

```powershell
rtk npm run check
rtk npm test
rtk npm run build
rtk proxy node scripts/local-validation.mjs
# Exclusivamente em contêiner descartável que não hospede a prévia:
rtk proxy node scripts/opportunity-upgrade-validation.mjs --reset-local-fixtures
```

O ensaio arquiva a base #52, aplica uma migração por vez, compara os campos
anteriores de onze tabelas (inclusive revisões e pagamentos), exercita a RPC do
frontend anterior e mantém a mesa desligada. Os ensaios antigos continuam
comparando os mesmos campos de negócio; novos `opportunity_id`/`starts_at` são
metadados da expansão, validados separadamente, não mutação das revisões anteriores.

Prévia: gateway local protegido, Supabase/Mailpit locais, perfis `example.invalid`.
Não usar a prévia Vercel ligada à configuração de produção para escrita. Evidências
externas e capturas: artefato “jornada-previa-externa” do SHA final. Falha de captura
nativa sob carga deve ser registrada e investigada com cenário isolado, preservando
as asserções; não desativar teste para deixar CI verde.
