# Conhecer o portal

Orientação para integrantes internos, implementada depois da publicação do acesso por senha/perfil do #57. Não cria cadastro de cliente, dados de exemplo ou tarefas reais.

## Uso diário

Depois de preparar senha/perfil e entrar em um espaço ativo, esta versão abre uma orientação de aproximadamente dois minutos. São seis a oito passos: prioridades, busca e navegação, jornada comercial, projetos/reuniões, contratos, financeiro quando autorizado, Equipe para administradores e ajuda.

**Pular tour**, fechar e Escape dispensam a abertura automática. **Concluir tour** também a dispensa. **Ajuda → Conhecer o portal** permite rever sempre; no celular, a Ajuda fica no menu de navegação. No último passo, **Concluir e abrir o guia de início** abre o material **Início diário dos sócios** na Base de conhecimento.

O tour não navega por registros nem executa ações. Não gera recorrências, aceita convites, envia e-mails, registra pagamentos ou inicia captura de tela. Mantém filtros, rascunhos e contexto; navegação para o guia só ocorre por escolha explícita. Não interrompe uma ficha, um campo em edição, rascunho não salvo ou outro diálogo. Alvos ausentes/recolhidos não impedem a orientação: o caminho textual continua disponível.

Cada passo inclui um recorte ilustrativo do controle com o caminho para encontrá-lo. O destaque na interface preserva a luminosidade do controle real e o diálogo usa um espaço livre ao lado, acima ou abaixo. No celular, o menu aparece temporariamente para orientar os passos de navegação. O tour restaura a rolagem e os grupos que expandiu. Se o controle não estiver visível ou a janela não comportar ambos, o recorte e o caminho continuam disponíveis. Os recortes são desenhados na interface com rótulos do portal e não incluem capturas de dados reais.

Os passos usam as mesmas capacidades da navegação. Comercial não recebe o passo financeiro nem Equipe; textos distinguem consulta de edição. Valores e dados de registros nunca entram no conteúdo. Áudio continua desativado no compartilhamento experimental, cujos limites não mudaram.

## Persistência e segurança

Migração exclusiva `20261205010000_product_tour.sql`. `hub_private.product_tours` armazena apenas conta, versão, estado e datas; sem valores, credenciais, documentos ou registros consultados. Tabela privada com RLS e sem acesso direto do app.

- `hub_product_tour(version)` consulta somente o estado da própria sessão; ausente significa `unseen`.
- `hub_set_product_tour(version,outcome)` aceita `skipped` ou `completed`, usando `auth.uid()`, sem parâmetro para outra pessoa.
- Ambas exigem senha, perfil pronto e vínculo ativo. Conta somente convidada, sem vínculo aceito, não participa.
- Uma linha por pessoa/versão, independentemente do espaço e dispositivo. Versão inicial: `portal-intro-v1`; deploys comuns não reiniciam o tour.
- Gravação atômica e idempotente: conclusão prevalece sobre “pulado” atrasado de outra sessão. Reabrir manualmente não apaga conclusão anterior.

Falha de sincronização não bloqueia o trabalho. O navegador guarda um estado pendente identificado por conta e versão, sem credenciais; tenta sincronizar ao recuperar conexão ou foco. Até conseguir, a dispensa entre dispositivos ainda não está garantida, e a mensagem explica isso. Falha de consulta não abre o tour automaticamente; a Ajuda permanece disponível. Interromper a sessão sem dispensar/concluir pode abrir novamente no próximo acesso.

Troca de conta, espaço ou conjunto de papéis desmonta a orientação anterior. Perda de vínculo fecha a interface quando a atualização existente de autorização detecta a mudança; as RPCs verificam autorização em cada chamada. Ler o estado não grava nada nem produz auditoria de negócio.

## Validação reproduzível

```sh
npm run check
npm test
npm run build
node scripts/start-local-stack.mjs
node scripts/local-validation.mjs product-tour-real.spec.mjs --workers=1
```

O job `password-profile` também executa a suíte do tour, além do Auth/perfil/convites. Artifact `tour-primeiro-acesso`: desktop e celular, claro/escuro, somente contas fictícias. Cobertura: estado próprio, acesso negado, perfil incompleto, concorrência com lock entre duas sessões, idempotência, dispensa em outro contexto, replay, foco, guia, falha 503/recuperação, celular, permissões e desativação. Isso não constitui declaração de conformidade WCAG completa nem pesquisa com usuários.

## Publicação e recuperação

1. Confirmar main e candidato final, checks e deployment #57 compatível. Não misturar migrações de outros trabalhos.
2. Dry-run exclusivo: somente `20261205010000`; se já aplicada, não reaplicar. Conferir preservação das tabelas existentes, RLS/grants e funções com `search_path` fechado.
3. Aplicar a migração antes do frontend. É aditiva: nenhuma RPC, tabela ou política de negócio anterior é substituída. O frontend #57 continua compatível.
4. Integrar o PR do tour após checks; confirmar READY e SHA no domínio https://hub.decifaz.com.br/. A abertura automática começa com esse frontend, sem flag extra ou e-mail.
5. Smoke anônimo da tela de senha e limites das RPCs, sem simular um integrante ou criar cadastros em produção. Testes autenticados que alteram estado usam apenas fixtures locais/CI.

Recuperação: voltar ao frontend #57 `78b18df` / `dpl_Fnj5xUc2rDqhgfeZR4iV2JUDtQBs` ou versão posterior compatível com senha/perfil. Manter tabela e dispensas do tour; não apagar dados ou desativar as restrições do acesso. Avisos internos ativos, e-mail de avisos desligado e transmissão experimental permanecem como publicados. Não há novos serviços, bibliotecas ou segredos para esta entrega.

Impeccable: extensão da identidade existente, sem alterar fontes/tokens oficiais. Doctor identificou avisos anteriores sobre tamanho/sidecar do DESIGN.md e hook ausente neste worktree; não são regressões do tour. Detector manual e revisão do resultado cobrem os arquivos novos.
