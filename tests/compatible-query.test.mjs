import test from 'node:test'
import assert from 'node:assert/strict'
import {readCompatible} from '../src/compatible-query.ts'
test('Leitura compatível recua apenas colunas novas, sem trocar a fonte autorizada',async()=>{
 let count=0;const previous=async()=>{count++;return{data:[{id:'ficticio'}],error:null}}
 assert.deepEqual(await readCompatible(async()=>({data:null,error:{code:'42703'}}),previous),{data:[{id:'ficticio'}],error:null});assert.equal(count,1)
 for(const code of ['42501','PGRST301','NETWORK']){const error={code};assert.equal((await readCompatible(async()=>({data:null,error}),previous)).error,error)}
 assert.deepEqual(await readCompatible(async()=>({data:[],error:null}),previous),{data:[],error:null});assert.equal(count,1)
})
