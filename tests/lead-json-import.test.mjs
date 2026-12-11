import test from 'node:test'
import assert from 'node:assert/strict'
import {parseLeadJson} from '../src/lead-json-import.ts'

test('Importação estruturada mantém campos omitidos e normaliza o CEP',()=>{
 const result=parseLeadJson(JSON.stringify({version:1,records:[
  {name:'Cadastro fictício',profile:{country:'ar',postal_code:'x5000 abc',needs:''},notes:'Fonte fictícia'},
 ]}))
 assert.deepEqual(result,[{name:'Cadastro fictício',notes:'Fonte fictícia',profile:{country:'AR',needs:'',postal_code:'X5000ABC'}}])
 assert.deepEqual(parseLeadJson('{"version":1,"records":[{"name":"Cadastro mínimo"}]}'),[{name:'Cadastro mínimo',profile:{}}])
})

test('Importação estruturada recusa valores e campos de decisão fora do modelo',()=>{
 assert.throws(()=>parseLeadJson('{"version":0,"records":[]}'),/version: 1/)
 assert.throws(()=>parseLeadJson('{"version":1,"records":[{"name":"Fictício","profile":{"budget":"99"}}]}'),/campo não permitido/)
 assert.throws(()=>parseLeadJson('{"version":1,"records":[{"name":"Fictício","city":null}]}'),/como texto/)
 assert.throws(()=>parseLeadJson('{"version":1,"records":[{"name":"Fictício","stage":"Ganho"}]}'),/campos de cadastro/)
 assert.throws(()=>parseLeadJson('{"version":1,"records":[{"profile":[]}]}'),/profile deve/)
})
