# Configuração reproduzível do Impeccable

O Doctor foi revisado em 29/11/2026. A identidade oficial, Poppins/Inter e as duas exceções específicas de fonte continuam aprovadas em `.impeccable/config.json`. Não há nova supressão de regra ou arquivo.

## Índice de design

`DESIGN.md` é a fonte normativa. O índice `.impeccable/design.json` carrega exemplos de componentes e metadados adicionais. A atualização preserva o documento e seus tokens, copia a narrativa sem reinterpretá-la e registra o hash do documento:

```powershell
rtk proxy node scripts/refresh-design-sidecar.mjs
rtk proxy node scripts/refresh-design-sidecar.mjs --check
```

Antes de atualizar, confira se os componentes e estilos citados continuam correspondendo ao documento. O teste de consistência compara a paleta e a narrativa; não certifica sozinho toda a implementação visual nem conformidade WCAG.

## Hooks em Windows e worktrees

A skill instalada localmente não deve ser copiada inteira para o Git. A worktree pode reutilizar a instalação da checkout principal por junction, sem duplicar binários. O script usa somente uma instalação existente, preserva destinos já presentes e chama o instalador oficial do hook:

```powershell
rtk proxy powershell.exe -NoProfile -File scripts/setup-impeccable.ps1
# Instalação em outro local: acrescentar -SkillPath com o diretório da skill.
rtk proxy .agents/skills/impeccable/scripts/impeccable.cmd doctor --json
```

Compatível com Windows PowerShell 5.1. Manifesto `.codex/hooks.json`, consentimento local, cache e junction são privados da máquina e permanecem ignorados. As exceções compartilhadas e os scripts reproduzíveis são versionados. O status deve indicar `.agents: wired` para esta integração Codex. A sessão precisa carregar o manifesto atualizado; o Codex pode exigir aprovação inicial em `/hooks`.

O hook executa o motor com o ambiente do agente, sem sandbox adicional. Ele emite achados e não bloqueia edições. Não habilitar outros harnesses que não estejam em uso nem versionar caminhos absolutos locais.

## Aviso informativo preservado

`design-md-sprawl` informa que o documento detalhado é carregado como mapa. Não é falha de funcionamento. O conteúdo foi preservado: compactação exige revisar e aprovar a proposta específica do comando `design-compact` antes de usar `--write`. Não há motivo para bloquear a publicação do portal por esse aviso.

## Recuperação

Esta manutenção não altera frontend, banco, Edge, preferências ou transmissão. Em caso de problema com ferramentas locais, restaure o índice anterior e confira o manifesto pelo instalador; não modifique dados do Hub. Não desligar detector ou ampliar exceções para esconder erros.
