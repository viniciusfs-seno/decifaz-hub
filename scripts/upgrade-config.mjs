import{copyFileSync,mkdirSync,readdirSync}from'node:fs'
import{join}from'node:path'

// CLI commands load referenced Auth templates even during a database-only dry-run.
// Copy public configuration artifacts, never env files or local secrets.
export function copySupabaseConfig(directory){
 mkdirSync(directory,{recursive:true})
 copyFileSync('supabase/config.toml',join(directory,'config.toml'))
 mkdirSync(join(directory,'templates'),{recursive:true})
 for(const name of readdirSync('supabase/templates').filter(name=>/^[a-z_]+[.]html$/.test(name)))copyFileSync(join('supabase/templates',name),join(directory,'templates',name))
}

export function upgradeCommandError(bin,args,result){
 let code=result.error?.code??'command_failed'
 for(const line of String(result.stdout??'').split('\n'))try{const data=JSON.parse(line);if(data.type==='error'&&/^[a-zA-Z0-9_]{1,80}$/.test(data.error?.code??''))code=data.error.code}catch{}
 const stage=args.filter(value=>['db','push','reset','status'].includes(value)).join(' ')
 return Error('Ensaio local recusado: '+bin+' '+stage+'; código='+code+'; saída='+String(result.status))
}
