import test from'node:test'
import assert from'node:assert/strict'
import{mkdtempSync,readFileSync,readdirSync,rmSync,existsSync}from'node:fs'
import{tmpdir}from'node:os'
import{join,resolve}from'node:path'
import{copySupabaseConfig,upgradeCommandError}from'../scripts/upgrade-config.mjs'

test('Ensaio copia configuração e todos os templates públicos referenciados, sem env',()=>{
 const prefix=join(tmpdir(),'hub-phase-config-'),root=mkdtempSync(prefix)
 try{
  const target=join(root,'supabase');copySupabaseConfig(target)
  assert.equal(readFileSync(join(target,'config.toml'),'utf8'),readFileSync('supabase/config.toml','utf8'))
  for(const match of readFileSync(join(target,'config.toml'),'utf8').matchAll(/content_path\s*=\s*"\.\/supabase\/([^"]+)"/g))assert.equal(existsSync(join(target,match[1])),true)
  assert.deepEqual(readdirSync(target).sort(),['config.toml','templates'])
 }finally{assert.ok(resolve(root).startsWith(resolve(prefix))&&resolve(root)!==resolve(tmpdir()));rmSync(root,{recursive:true,force:true})}
})

test('Diagnóstico de ensaio retorna estágio/código sem copiar saída ou argumentos privados',()=>{
 const error=upgradeCommandError('npx',['supabase','db','push','private_argument'],{status:1,stdout:JSON.stringify({type:'error',error:{code:'DbConfigLoadError',message:'private_value'}}),stderr:'private_header'})
 assert.match(error.message,/db push; código=DbConfigLoadError; saída=1/);assert.doesNotMatch(error.message,/private/)
})
