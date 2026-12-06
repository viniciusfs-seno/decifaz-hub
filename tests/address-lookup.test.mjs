import test from 'node:test'
import assert from 'node:assert/strict'
import {argentinaProvinces,displayBusinessLocation,fillSuggestion,postalCode,searchAddress,validPostal} from '../src/address-lookup.ts'

const fields={country:'AR',city:'Rosario',uf:'',address_region:'Santa Fe',postal_code:'S2000ABC',street:'Calle Ficticia',number:'12',district:'',municipality_id:''}

test('Códigos postais mantêm o formato do país, inclusive CPA e código argentino antigo',()=>{
 assert.equal(postalCode('BR','01001-000'),'01001000')
 assert.equal(postalCode('AR','s2000 abc'),'S2000ABC')
 assert.equal(postalCode('GB','SW1A 1AA'),'SW1A 1AA')
 assert.ok(validPostal('AR','2000'));assert.ok(validPostal('AR','S2000ABC'));assert.ok(!validPostal('AR','01001000'))
 assert.equal(displayBusinessLocation('Rosario',{...fields,site_type:'none'}),'Sem sede física · Rosario · Santa Fe · Argentina')
 // Old free-text address no longer exists: the server moves it to street or location link.
 assert.equal(displayBusinessLocation('Fortaleza',{address:'Texto legado'}),'Fortaleza')
})

test('Georef recebe apenas os parâmetros territoriais e retorna sugestões sem inventar CPA',async()=>{
 const request=async(url,options)=>{
  assert.equal(url.hostname,'apis.datos.gob.ar')
  assert.deepEqual(Object.fromEntries(url.searchParams),{max:'8',provincia:'Santa Fe',direccion:'Calle Ficticia 12',localidad:'Rosario'})
  assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer')
  return Response.json({direcciones:[{nomenclatura:'Calle Ficticia, Rosario, Santa Fe',calle:{nombre:'Calle Ficticia'},provincia:{nombre:'Santa Fe'},localidad_censal:{nombre:'Rosario'}}]})
 }
 const [match]=await searchAddress('street',fields,new AbortController().signal,request)
 assert.equal(match.fields.city,'Rosario');assert.equal(match.fields.postal_code,undefined)
})

test('CEP genérico conserva sugestão de cidade e não fabrica logradouro',async()=>{
 const request=async url=>{
  assert.equal(url.href,'https://viacep.com.br/ws/01001000/json/')
  return Response.json({cep:'01001-000',localidade:'São Paulo',uf:'SP',ibge:'3550308',logradouro:''})
 }
 const [match]=await searchAddress('postal',{...fields,country:'BR',postal_code:'01001-000'},new AbortController().signal,request)
 assert.equal(match.fields.city,'São Paulo');assert.equal(match.fields.street,'')
})

test('Sugestão preenche só campos vazios e não editados durante a consulta',()=>{
 const empty={country:'BR',city:'',uf:'',address_region:'',postal_code:'01001000',street:'',number:'',district:'',municipality_id:''}
 const suggestion={label:'Praça da Sé',fields:{city:'São Paulo',uf:'SP',street:'Praça da Sé',district:'Sé'}}
 assert.deepEqual(fillSuggestion(suggestion,['uf','city'],empty,{},empty,{}),{uf:'SP',city:'São Paulo'})
 assert.deepEqual(fillSuggestion(suggestion,['uf','city'],empty,{},{...empty,city:'Santos'},{city:1}),{uf:'SP'})
 assert.deepEqual(fillSuggestion(suggestion,['street','district'],empty,{street:1},{...empty,street:'Rua digitada'},{street:2}),{district:'Sé'})
})

test('Localidade argentina pode substituir o texto digitado na busca, mas preserva a província informada',()=>{
 const typed={...fields,city:'Rosa',address_region:'Santa Fe'}
 const suggestion={label:'Rosario · Santa Fe',fields:{city:'Rosario',address_region:'Santa Fe'}}
 assert.deepEqual(fillSuggestion(suggestion,['city','address_region'],typed,{city:3},typed,{city:3},['city']),{city:'Rosario'})
 assert.deepEqual(fillSuggestion(suggestion,['city'],typed,{city:3},{...typed,city:'Rosari'},{city:4},['city']),{})
 assert.equal(argentinaProvinces.length,24);assert.ok(argentinaProvinces.includes('Ciudad Autónoma de Buenos Aires'))
})
