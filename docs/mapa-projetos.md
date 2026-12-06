# Mapa dos projetos no Dashboard

O painel **Onde a Decifaz está** mostra um pino com o símbolo da Decifaz em cada cidade que tem projeto. Ele usa os mesmos projetos que o Dashboard já carrega, respeitando o papel de quem consulta. Projetos na mesma cidade formam um único pino com a contagem. Selecione o pino ou o nome do local na lista para ver os projetos, e abra a ficha a partir dali.

## De onde vem a posição

A posição é a da cidade do estabelecimento do projeto, nunca o endereço exato.

- **Brasil:** o código IBGE salvo no cadastro ou, sem ele, um nome de município único na UF informada. A posição é o centroide oficial do município, gravado em `public/referencias/municipios-centroides.json`. Nada é consultado fora do Hub.
- **Argentina:** o navegador consulta o Georef com apenas a localidade e a província. O nome da empresa e os dados do projeto não são enviados. O resultado fica em memória enquanto a página estiver aberta.
- **Outros países:** ainda sem coordenadas. O projeto aparece em **projetos sem posição no mapa**, com o motivo.

Um projeto também fica fora do mapa quando o estabelecimento não tem cidade ou o município não é encontrado. Corrigir a cidade e a UF na ficha resolve.

## Referências do mapa

`scripts/snapshot-map.mjs` gera os contornos e os centroides a partir do IBGE e do Natural Earth (via `world-atlas`). O script falha sem sobrescrever nada se uma fonte estiver incompleta. Revise o diff e os arquivos `.meta.json` antes de commitar uma atualização.

```sh
node scripts/snapshot-map.mjs
```

Validação local: `node scripts/local-validation.mjs projects-map-real.spec.mjs --workers=1`, com dados fictícios. As capturas ficam em `.validation/projects-map`.
