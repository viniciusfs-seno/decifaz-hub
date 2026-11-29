import fs from 'node:fs'
import {createHash} from 'node:crypto'

const design=fs.readFileSync('DESIGN.md','utf8'),text=design.replaceAll('\r\n','\n')
const file='.impeccable/design.json',sidecar=JSON.parse(fs.readFileSync(file,'utf8'))
const section=name=>text.split('\n## '+name+'\n')[1]?.split('\n## ')[0]?.trim()??''
const colors=text.match(/\ncolors:\n([\s\S]*?)\ntypography:/)?.[1]??''
const palette=Object.fromEntries([...colors.matchAll(/^  ([\w-]+): "([^"]+)"$/gm)].map(m=>[m[1],m[2]]))
if(!Object.keys(palette).length)throw Error('Paleta documentada ausente')
for(const [key,value] of Object.entries(palette))if(sidecar.extensions.colorMeta[key]?.canonical!==value)throw Error('Conferir token de cor: '+key)
const overview=section('Overview'),characteristics=overview.split('**Key Characteristics:**')[1]??''
const bullets=value=>value.split('\n').filter(l=>l.startsWith('- ')).map(l=>l.slice(2).trim())
const narrative={
 northStar:overview.match(/\*\*Creative North Star: "([^"]+)"\*\*/)?.[1]??'',
 overview:overview.replace(/^\*\*Creative North Star:[^\n]+\n*/,'').split('**Key Characteristics:**')[0].trim(),
 keyCharacteristics:bullets(characteristics),
 rules:[['Colors','colors'],['Typography','typography'],['Elevation & Depth','elevation']].flatMap(([name,id])=>[...section(name).matchAll(/\*\*(The [^.]+ Rule)\.\*\* ([^\n]+)/g)].map(m=>({name:m[1],body:m[2],section:id}))),
 dos:bullets(section("Do's and Don'ts").split('### Do:')[1]?.split("### Don't:")[0]??''),
 donts:bullets(section("Do's and Don'ts").split("### Don't:")[1]??'')
}
const source={designSha256:createHash('sha256').update(text).digest('hex'),files:['src/style.css','src/shared-workspace.css','src/workbench.css','src/ui.tsx','src/portal-patterns.tsx']}
const stale=JSON.stringify(sidecar.narrative)!==JSON.stringify(narrative)||sidecar.extensions.source?.designSha256!==source.designSha256
if(process.argv.includes('--check')){
 if(stale)throw Error('Índice desatualizado; execute node scripts/refresh-design-sidecar.mjs após revisar DESIGN.md e os componentes.')
 console.log('DESIGN.md e índice auxiliar consistentes; '+Object.keys(palette).length+' cores verificadas. Nenhuma alteração visual.');process.exit()
}
sidecar.narrative=narrative;sidecar.extensions.source=source;sidecar.generatedAt=new Date().toISOString()
fs.writeFileSync(file,JSON.stringify(sidecar,null,2)+'\n')
console.log('Índice atualizado a partir de DESIGN.md, sem reescrever o documento ou os tokens aprovados.')
