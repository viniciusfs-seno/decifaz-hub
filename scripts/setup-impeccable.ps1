param([string]$SkillPath)
$ErrorActionPreference='Stop'
$repoPath=(git rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Execute dentro do repositório.' }
$destination=Join-Path $repoPath '.agents\skills\impeccable'
if (-not (Test-Path -LiteralPath (Join-Path $destination 'SKILL.md'))) {
 if (-not $SkillPath) {
  $commonPath=(git rev-parse --path-format=absolute --git-common-dir).Trim()
  $SkillPath=Join-Path (Split-Path $commonPath) '.agents\skills\impeccable'
 }
 $SkillPath=(Resolve-Path -LiteralPath $SkillPath).Path
 if (-not (Test-Path -LiteralPath (Join-Path $SkillPath 'SKILL.md'))) { throw 'Indique uma instalação existente com -SkillPath. Nada será baixado.' }
 if (Test-Path -LiteralPath $destination) { throw 'Destino existente sem SKILL.md; preserve-o e confira manualmente.' }
 git -C $repoPath check-ignore --quiet --no-index .agents/skills/impeccable/SKILL.md
 if ($LASTEXITCODE -ne 0) { throw 'A instalação local precisa estar ignorada pelo Git.' }
 New-Item -ItemType Directory -Path (Split-Path $destination) -Force | Out-Null
 New-Item -ItemType Junction -Path $destination -Target $SkillPath | Out-Null
}
Push-Location $repoPath
try {
 & (Join-Path $destination 'scripts\impeccable.cmd') hooks on
 if ($LASTEXITCODE -ne 0) { throw 'Não foi possível configurar os hooks.' }
 & (Join-Path $destination 'scripts\impeccable.cmd') hooks status
 if ($LASTEXITCODE -ne 0) { throw 'Não foi possível verificar os hooks.' }
} finally { Pop-Location }
