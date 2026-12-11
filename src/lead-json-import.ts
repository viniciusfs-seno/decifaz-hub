import {importFields,mappedBody,type ImportBody} from './csv-import.ts'

const basicFields=['name','segment','city','notes']
const profileFields=new Set<string>(importFields.map(([key])=>key).filter(key=>!basicFields.includes(key)&&key!=='address'&&key!=='region'))
const object=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value)

export function parseLeadJson(text:string):ImportBody[]{
 if(new TextEncoder().encode(text).length>2e6)throw Error('Use um JSON de até 2 MB.')
 let document:unknown
 try{document=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('JSON inválido. Confira aspas, vírgulas e o fechamento das chaves.')}
 if(!object(document)||document.version!==1||!Array.isArray(document.records)||Object.keys(document).some(key=>key!=='version'&&key!=='records'))throw Error('Use o objeto com version: 1 e a lista records do modelo.')
 if(document.records.length<1||document.records.length>1000)throw Error('Informe de 1 a 1000 registros por lote.')
 return document.records.map((row:unknown,index:number)=>{
  const line=index+1
  if(!object(row)||Object.keys(row).some(key=>key!=='profile'&&!basicFields.includes(key)))throw Error(`Registro ${line}: use somente os campos de cadastro do modelo.`)
  if('profile' in row&&!object(row.profile))throw Error(`Registro ${line}: profile deve ser um objeto.`)
  const profile=object(row.profile)?row.profile:{}
  if(Object.keys(profile).some(key=>!profileFields.has(key)))throw Error(`Registro ${line}: profile contém um campo não permitido no cadastro inicial.`)
  const values={...Object.fromEntries(Object.entries(row).filter(([key])=>key!=='profile')),...profile}
  const keys=Object.keys(values).sort()
  const fields=keys.map(key=>{
   const value=values[key]
   if(typeof value!=='string')throw Error(`Registro ${line}: informe os valores como texto. Omita os campos desconhecidos.`)
   return value
  })
  return mappedBody(fields,Object.fromEntries(keys.map((key,position)=>[key,String(position)])))
 })
}

export const leadJsonSample=JSON.stringify({version:1,records:[{name:'Estabelecimento fictício',city:'Fortaleza',profile:{country:'BR',site_type:'unknown',needs:'Necessidade relatada. Verificar na próxima abordagem.'},notes:'Fonte: anotação fictícia de pesquisa.'}]},null,2)
