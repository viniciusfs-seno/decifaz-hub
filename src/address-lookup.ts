export const argentinaProvinces='Buenos Aires|Catamarca|Chaco|Chubut|Ciudad Autónoma de Buenos Aires|Córdoba|Corrientes|Entre Ríos|Formosa|Jujuy|La Pampa|La Rioja|Mendoza|Misiones|Neuquén|Río Negro|Salta|San Juan|San Luis|Santa Cruz|Santa Fe|Santiago del Estero|Tierra del Fuego, Antártida e Islas del Atlántico Sur|Tucumán'.split('|')
export const brazilStates='AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const codes='AD AE AF AG AI AL AM AO AQ AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ')
const names=new Intl.DisplayNames('pt-BR',{type:'region'})
export const countryName=(code:string)=>names.of(/^[A-Z]{2}$/.test(code)?code:'BR')??code
export function displayBusinessLocation(city:string,profile:Record<string,unknown>){
 const field=(key:string)=>typeof profile[key]==='string'?profile[key] as string:''
 const physical=field('site_type')!=='none'
 const country=field('country')
 const street=physical?[field('street'),field('number'),field('complement'),field('district')]:['Sem sede física']
 const parts=[...street,city,field('uf')||field('address_region'),physical?field('postal_code'):'',country?countryName(country):''].filter(Boolean)
 if(physical&&!street.some(Boolean))parts.unshift(...[field('address'),field('region')].filter(Boolean))
 return parts.join(' · ')||'Não informada'
}
export const addressCountries=['BR','AR',...codes.sort((a,b)=>countryName(a).localeCompare(countryName(b),'pt-BR'))]
export type AddressFields={country:string;city:string;uf:string;address_region:string;postal_code:string;street:string;number:string;district:string;municipality_id:string;complement?:string;location_url?:string}
export type AddressSuggestion={label:string;fields:Partial<AddressFields>}
export type FieldVersions=Partial<Record<keyof AddressFields,number>>
// Fills only fields that were empty when the lookup started and were not edited while it ran.
// `replace` lists the fields that the lookup itself was querying, which the chosen suggestion may overwrite.
export function fillSuggestion(suggestion:AddressSuggestion,keys:readonly (keyof AddressFields)[],snapshot:AddressFields,versions:FieldVersions,current:AddressFields,edits:FieldVersions,replace:readonly (keyof AddressFields)[]=[]){
 const patch:Partial<AddressFields>={}
 for(const key of keys){
  const chosen=suggestion.fields[key]
  if(chosen&&(replace.includes(key)||!snapshot[key]&&!current[key])&&edits[key]===versions[key])patch[key]=chosen
 }
 return patch
}
export type LookupKind='postal'|'street'|'locality'|'province'
export function postalCode(country:string,value:string){
 const code=value.trim()
 if(country==='BR')return code.replace(/^([0-9]{5})-([0-9]{3})$/,'$1$2')
 return country==='AR'?code.toUpperCase().replace(/\s+/g,''):code
}
export function validPostal(country:string,code:string){
 return !code||(country==='BR'?/^\d{8}$/.test(code):country==='AR'?/^(?:[A-Z]\d{4}[A-Z]{3}|\d{4})$/.test(code):code.length<=24)
}
const text=(v:unknown)=>typeof v==='string'?v.trim():''

export async function searchAddress(kind:LookupKind,fields:AddressFields,signal:AbortSignal,request=fetch):Promise<AddressSuggestion[]>{
 const {country,city,uf,address_region,street,number}=fields
 let url:URL
 if(country==='BR'){
  const cep=postalCode(country,fields.postal_code)
  if(kind==='postal'&&!/^\d{8}$/.test(cep))throw Error('Informe os oito dígitos do CEP.')
  if(kind==='street'&&(!brazilStates.includes(uf)||city.trim().length<3||street.trim().length<3))throw Error('Informe UF, cidade e ao menos três letras do logradouro.')
  if(kind!=='postal'&&kind!=='street')return []
  const query=kind==='postal'?cep:[uf,city.trim(),street.trim()].map(encodeURIComponent).join('/')
  url=new URL(`https://viacep.com.br/ws/${query}/json/`)
 }else if(country==='AR'&&kind!=='postal'){
  if(kind==='locality'&&city.trim().length<2)throw Error('Digite pelo menos duas letras da localidade.')
  if(kind==='street'&&(!address_region.trim()||!city.trim()||street.trim().length<3))throw Error('Informe província, localidade e logradouro.')
  const path=kind==='street'?'direcciones':kind==='province'?'provincias':'localidades'
  url=new URL(`https://apis.datos.gob.ar/georef/api/v2.0/${path}`)
  url.searchParams.set('max',kind==='province'?'24':'8')
  if(kind!=='province'&&address_region.trim())url.searchParams.set('provincia',address_region.trim())
  if(kind==='street'){
   url.searchParams.set('direccion',[street.trim(),number.trim()].filter(Boolean).join(' '))
   url.searchParams.set('localidad',city.trim())
  }else if(kind==='locality')url.searchParams.set('nombre',city.trim())
 }else return []
 const response=await request(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'})
 if(!response.ok)throw Error('A consulta está indisponível. Você pode continuar manualmente.')
 const data=await response.json()
 if(country==='BR')return (Array.isArray(data)?data:[data]).slice(0,8).flatMap(row=>{
  if(!row||row.erro||!text(row.localidade)||!brazilStates.includes(text(row.uf)))return []
  return [{label:[text(row.logradouro),text(row.bairro),text(row.localidade),text(row.uf),text(row.cep)].filter(Boolean).join(' · '),fields:{city:text(row.localidade),uf:text(row.uf),district:text(row.bairro),street:text(row.logradouro),postal_code:postalCode('BR',text(row.cep)),municipality_id:text(row.ibge)}}]
 })
 if(kind==='province')return (data.provincias??[]).slice(0,24).flatMap((row:{nome?:string;nombre?:string})=>text(row.nombre)?[{label:text(row.nombre),fields:{address_region:text(row.nombre)}}]:[])
 if(kind==='locality')return (data.localidades??[]).slice(0,8).flatMap((row:{nombre?:string;provincia?:{nombre?:string}})=>text(row.nombre)?[{label:[text(row.nombre),text(row.provincia?.nombre)].filter(Boolean).join(' · '),fields:{city:text(row.nombre),address_region:text(row.provincia?.nombre)}}]:[])
 return (data.direcciones??[]).slice(0,8).flatMap((row:{nomenclatura?:string;altura?:{valor?:number};calle?:{nombre?:string};localidad_censal?:{nombre?:string};provincia?:{nombre?:string}})=>text(row.nomenclatura)?[{label:text(row.nomenclatura),fields:{street:text(row.calle?.nombre),number:row.altura?.valor&&row.altura.valor>0?String(row.altura.valor):'',city:text(row.localidad_censal?.nombre),address_region:text(row.provincia?.nombre)}}]:[])
}
