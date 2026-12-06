# Moeda por proposta

Cada proposta é cobrada em **reais (BRL)** ou em **pesos argentinos (ARS)**. A moeda fica em **Valores e condições**, junto da implantação e da mensalidade. Só quem define preços (Administração) escolhe a moeda.

## Sugestão

Para um estabelecimento cujo país cadastrado é Argentina, a proposta nova começa em pesos e o editor avisa que é uma sugestão. Reais continuam disponíveis. Nos demais casos a sugestão é reais. Ao trocar o estabelecimento antes de escolher a moeda, a sugestão acompanha o novo estabelecimento. Depois que alguém escolhe, a escolha é mantida.

O banco aplica a mesma regra quando a proposta chega sem moeda, e recusa qualquer moeda diferente de BRL e ARS. Quem não define preços não envia moeda. Uma edição desse papel mantém a moeda já gravada.

## O que herda a moeda

- O projeto copia a proposta aceita, com a moeda.
- Previsões, recebimentos e estornos seguem a proposta de origem.
- Um contrato criado a partir de uma proposta usa a moeda dela, mesmo que o pedido traga outra. Um contrato avulso escolhe a moeda no cadastro.
- As obrigações e despesas da própria Decifaz continuam em reais.

Registros anteriores a esta mudança não têm moeda gravada e são tratados como reais.

## Totais

Valores em moedas diferentes nunca são somados nem convertidos. Onde há receita, o total aparece por moeda, lado a lado: `R$ 2.400,00 · ARS 200.000,00`. Pesos só aparecem quando existem.

- **Financeiro** e **Dashboard**: receita prevista, recebida, saldo e atraso por moeda. Despesas em reais. O CSV ganhou a coluna `Moeda`.
- **Revisão financeira semanal**: cada origem informa a moeda. Os totais de receita em reais continuam em `totals` e os de pesos vão para `totals_ars`. Fotografias fechadas antes da mudança mostram somente reais.
- **Histórico por mês**: `receita_prevista` e `receita_realizada` contam só reais; pesos estão em `receita_prevista_ars` e `receita_realizada_ars`.
- **Indicadores gerenciais**: a soma e a lista mostram cada moeda; o CSV ganhou a coluna `Moeda`.
- **Oportunidades**: o potencial traz `potential_currency`, inclusive na exportação.

## Regressão

- `supabase/tests/moeda.sql`: sugestão, escolha explícita, recusa de outra moeda, papel comercial, herança no projeto, totais semanais e mensais, e contratos.
- `tests/currency.test.mjs` e `tests/shared-finance.test.mjs`: formatação e totais separados.
- `e2e/currency-real.spec.mjs`: editor sugere pesos para a Argentina, grava ARS e o Financeiro mostra reais e pesos separados.
