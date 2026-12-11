import test from 'node:test'
import assert from 'node:assert/strict'
import {leadSaveError,verifyLead} from '../src/lead-save-validation.ts'

const base={code:'checked',criteria:'identity,location,contact',note:'Fonte fictícia conferida',segment:'Varejo',city:'Aracaju',hasContact:true}

test('Verificação cadastral orienta a corrigir critérios, evidência e campos exigidos',()=>{
 assert.deepEqual(verifyLead({...base,code:'pending',criteria:''}),undefined)
 assert.deepEqual(verifyLead({...base,code:'partial',criteria:'identity,contact'}),undefined)
 assert.equal(verifyLead({...base,code:'partial',criteria:''}).field,'verification')
 assert.equal(verifyLead({...base,code:'partial'}).field,'verification')
 assert.equal(verifyLead({...base,criteria:'location'}).field,'verification')
 assert.equal(verifyLead({...base,note:' '}).field,'evidence')
 assert.equal(verifyLead({...base,segment:''}).field,'segment')
 assert.equal(verifyLead({...base,city:''}).field,'location')
 assert.equal(verifyLead({...base,hasContact:false}).field,'contact')
 assert.equal(verifyLead(base),undefined)
})

test('Erros de ficha só mostram mensagens de interface e distinguem causas',()=>{
 assert.equal(leadSaveError({code:'22023',message:'Confira os critérios e registre a evidência da verificação'}).field,'verification')
 assert.match(leadSaveError({code:'42501'}).message,/seu papel/)
 assert.match(leadSaveError(new TypeError('Failed to fetch')).message,/conexão/)
 assert.doesNotMatch(leadSaveError({code:'22023',message:'detalhe interno'}).message,/detalhe interno/)
 assert.doesNotMatch(leadSaveError({code:'XX000',message:'detalhe interno'}).message,/detalhe interno/)
})
