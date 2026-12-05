import test from 'node:test'
import assert from 'node:assert/strict'
import {displayBusinessLocation,postalCode,searchAddress,validPostal} from '../src/address-lookup.ts'

const fields={country:'AR',city:'Rosario',uf:'',address_region:'Santa Fe',postal_code:'S2000ABC',street:'Calle Ficticia',number:'12',district:'',municipality_id:''}

test('Códigos postais mantêm o formato do país, inclusive CPA e código argentino antigo',()=>{
 assert.equal(postalCode('BR','01001-000'),'01001000')
 assert.equal(postalCode('AR','s2000 abc'),'S2000ABC')
 assert.equal(postalCode('GB','SW1A 1AA'),'SW1A 1AA')
 assert.ok(validPostal('AR','2000'));assert.ok(validPostal('AR','S2000ABC'));assert.ok(!validPostal('AR','01001000'))
 assert.equal(displayBusinessLocation('Rosario',{...fields,site_type:'none'}),'Sem sede física · Rosario · Santa Fe · Argentina')
 assert.match(displayBusinessLocation('Fortaleza',{address:'Texto legado'}),/Texto legado/)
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
