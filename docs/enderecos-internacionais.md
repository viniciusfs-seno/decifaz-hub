# Endereços internacionais

Em **Meu cadastro → Contato e local de atuação**, escolha o país e informe a cidade ou localidade e a região de trabalho. O endereço profissional ou ponto de referência permanece opcional. Na Argentina o telefone começa com `+54`. A Administração autorizada vê país, região e localidade na consulta de Equipe.

No **CRM → ficha → Editar dados do estabelecimento → Localização**, indique se o estabelecimento tem sede física. A Triagem também oferece localização quando uma empresa é criada. Se ainda não souber, mantenha **Ainda não informado**. Para uma empresa sem sede, registre a cidade de atuação se conhecida. Marcar **Sem sede física** oculta e preserva um endereço já registrado. Ao editar e alternar países, os valores da edição de cada país ficam em memória. O salvamento usa apenas o país selecionado. O endereço e a região em texto legado continuam editáveis.

### Sugestões e dados enviados

- Brasil: ao completar os oito dígitos do CEP, o ViaCEP é consultado automaticamente. UF e cidade vazias são preenchidas na hora; logradouro e bairro aparecem como sugestão para confirmar. A busca de CEP pelo logradouro continua no botão. A cidade oferece autocompletar pela referência local do IBGE, também em Meu cadastro, e escolher um município preenche a UF. Um CEP genérico pode indicar somente município e UF. [Documentação ViaCEP](https://viacep.com.br/)
- Argentina: a província oferece autocompletar com as 24 jurisdições oficiais, sem consulta externa. A localidade consulta o Georef depois de três letras e uma pausa na digitação; escolher a sugestão corrige o nome e preenche a província vazia. O logradouro da sede continua no botão. Os resultados exigem escolha e usam atribuição. A API é pública e gratuita e documenta 40 consultas por minuto. Para o Código Postal Argentino, digite o CPA alfanumérico ou mantenha o código antigo de quatro dígitos. A consulta oficial de CPA abre em aba separada. [Georef](https://www.argentina.gob.ar/georef/condiciones-de-uso-y-licencia) · [Correo Argentino](https://www.correoargentino.com.ar/formularios/cpa)
- Outros países: preenchimento manual com o código postal local, inclusive espaços internos e hífens.

O navegador envia ao provedor somente os dados necessários para cada consulta: CEP, ou UF, cidade e logradouro no Brasil; província e localidade na Argentina. A referência profissional, o nome do integrante, o telefone, o nome da empresa e as credenciais do Hub ficam fora das requisições aos provedores. Sugestões preenchem campos que estavam vazios e continuam vazios. Consultas têm tempo limite de 6 segundos e são canceladas quando muda o contexto relevante. Dados podem ser preenchidos manualmente mesmo se a busca falhar.

### Importação, exportação e publicação

Use `BR`, `AR`, `PT` ou outro código de país ISO de duas letras na coluna **País (ISO)**. **Estado ou província**, **CEP ou código postal** e **Tipo de sede** são opcionais. Para tipo de sede use `physical`, `none` ou `unknown`. O cabeçalho anterior `CEP` continua mapeável. O CSV do CRM inclui país, região e campos de sede no recorte autorizado. País, código e região são pesquisáveis no CRM. A exportação continua usando as permissões do servidor.

A migração `20261205190959_enderecos_internacionais.sql` acrescenta país, região e código postal ao perfil de trabalho, e amplia as validações e os campos permitidos nas RPCs comerciais, sem reescrever cadastros. Perfis existentes herdam `BR` e seus dados de trabalho continuam válidos. Cadastros comerciais sem país explícito continuam no fluxo brasileiro, sem converter texto, assumir sede nem preencher um país no histórico. Revisões, eventos, RLS e papéis continuam valendo. Um payload antigo do perfil preserva os campos internacionais existentes.

Para publicar após revisão, conferir os checks do candidato, executar o dry-run e aplicar exclusivamente a migração acima. Verificar colunas, RPCs e permissões antes do frontend. Em recuperação, voltar ao frontend anterior com a expansão preservada. Enquanto a versão anterior estiver ativa, use a versão nova para editar as localizações internacionais. Nenhuma alteração nas Edge Functions, nos provedores de autenticação ou nas credenciais.

Validação reproduzível no Supabase local, com dados fictícios:

```sh
npm run check
npm test
npm run build
node scripts/start-local-stack.mjs
node scripts/local-validation.mjs account-access-real.spec.mjs commercial-registration-real.spec.mjs import-real.spec.mjs opportunity-desk-real.spec.mjs --workers=1
```
