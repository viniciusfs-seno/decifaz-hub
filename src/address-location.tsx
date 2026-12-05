import {useEffect,useId,useRef,useState} from 'react'
import {addressCountries,brazilStates,countryName,postalCode,searchAddress,validPostal,type AddressFields,type AddressSuggestion,type LookupKind} from './address-lookup'

type Municipality={id:string;name:string;uf:string}
type Props={value:AddressFields;onChange:(patch:Partial<AddressFields>)=>void;required?:boolean;business?:boolean;streetLookup?:boolean;identity?:string}

export function AddressLocation({value,onChange,required,business,streetLookup,identity}:Props){
 const id=useId(),[cities,setCities]=useState<Municipality[]>([]),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const [results,setResults]=useState<{kind:LookupKind;rows:AddressSuggestion[];snapshot:AddressFields;edits:Partial<Record<keyof AddressFields,number>>;identity?:string}|null>(null)
 const [localityQuery,setLocalityQuery]=useState(''),[streetQuery,setStreetQuery]=useState('')
 const active=useRef<AbortController|null>(null),requestedKind=useRef<LookupKind|null>(null),postalInput=useRef<HTMLInputElement>(null),latest=useRef({value,onChange,identity}),dormant=useRef<Record<string,AddressFields>>({}),edits=useRef<Partial<Record<keyof AddressFields,number>>>({})
 latest.current={value,onChange,identity}
 const br=value.country==='BR',ar=value.country==='AR'
 useEffect(()=>{if(!br||!business)return;let mounted=true;void fetch(import.meta.env.BASE_URL+'referencias/municipios-ibge.json').then(r=>r.ok?r.json():[]).then(data=>{if(mounted&&Array.isArray(data))setCities(data)}).catch(()=>{});return()=>{mounted=false}},[br,business])
 useEffect(()=>{dormant.current={};edits.current={};setBusy(false);setResults(null);setNotice('');setLocalityQuery('');setStreetQuery('');return()=>{active.current?.abort();active.current=null}},[identity])
 useEffect(()=>{postalInput.current?.setCustomValidity(validPostal(value.country,postalCode(value.country,value.postal_code))?'':'Confira o código postal para o país selecionado.')},[value.country,value.postal_code])
 function invalidate(){active.current?.abort();active.current=null;setBusy(false);setResults(null);setNotice('')}
 function edit(patch:Partial<AddressFields>,queryChanged=true){
  if(queryChanged)invalidate()
  for(const key of Object.keys(patch) as (keyof AddressFields)[])edits.current[key]=(edits.current[key]??0)+1
  onChange(patch)
 }
 function changeCountry(country:string){
  dormant.current[value.country]=value;setLocalityQuery('');setStreetQuery('')
  edit(dormant.current[country]??{country,city:'',uf:'',address_region:'',postal_code:'',street:'',number:'',district:'',municipality_id:'',complement:'',location_url:''})
 }
 function changeCity(city:string){
  if(!br){edit({city,municipality_id:''});return}
  const matches=cities.filter(row=>row.name.localeCompare(city,'pt-BR',{sensitivity:'base'})===0&&(!value.uf||row.uf===value.uf))
  edit(matches.length===1?{city:matches[0].name,uf:matches[0].uf,municipality_id:matches[0].id}:{city,municipality_id:''})
 }
 async function lookup(kind:LookupKind){
  invalidate()
  const controller=new AbortController(),snapshot={...value},versions={...edits.current}
  const query=kind==='locality'&&localityQuery.trim()?{...snapshot,city:localityQuery.trim()}:kind==='street'&&ar&&streetQuery.trim()?{...snapshot,street:streetQuery.trim(),number:''}:snapshot
  active.current=controller;requestedKind.current=kind;setBusy(true);setNotice('Consultando sugestões…')
  const timeout=setTimeout(()=>controller.abort(),6000)
  try{
   const rows=await searchAddress(kind,query,controller.signal)
   if(active.current!==controller||latest.current.identity!==identity||latest.current.value.country!==snapshot.country)return
   if(controller.signal.aborted)throw new Error('Tempo de consulta esgotado.')
   setResults(rows.length?{kind,rows,snapshot,edits:versions,identity}:null)
   setNotice(rows.length?'Escolha uma sugestão para aplicar.':kind==='postal'?'CEP indisponível ou não encontrado. Preencha manualmente.':'Nenhuma sugestão encontrada. Preencha manualmente.')
  }catch(error){
   if(active.current===controller)setNotice(kind==='postal'?'CEP indisponível ou não encontrado. Preencha manualmente.':(error instanceof Error&&error.message.startsWith('Informe')||error instanceof Error&&error.message.startsWith('Digite'))?error.message:'Consulta indisponível. Preencha manualmente.')
  }finally{clearTimeout(timeout);if(active.current===controller){active.current=null;setBusy(false)}}
 }
 function apply(suggestion:AddressSuggestion){
  if(!results||results.identity!==identity||results.snapshot.country!==value.country)return
  const patch:Partial<AddressFields>={}
  for(const key of ['city','uf','address_region','postal_code','street','number','district'] as const){
   const chosen=suggestion.fields[key]
   if(chosen&&!results.snapshot[key]&&!value[key]&&edits.current[key]===results.edits[key])patch[key]=chosen
  }
  if(br&&business&&suggestion.fields.municipality_id&&cities.some(row=>row.id===suggestion.fields.municipality_id&&row.name===(patch.city??value.city)&&row.uf===(patch.uf??value.uf)))patch.municipality_id=suggestion.fields.municipality_id
  edit(patch);setNotice(Object.keys(patch).length?'Sugestões aplicadas aos campos vazios.':'Os campos preenchidos foram preservados. Você pode editá-los manualmente.')
 }
 const municipalityHints=br&&business?cities.filter(row=>(!value.uf||row.uf===value.uf)&&value.city.length>=2&&row.name.toLowerCase().includes(value.city.toLowerCase())).slice(0,40):[]
 return <>
  <div className="field"><label htmlFor={id+'-country'}>{business?'País':'País de atuação'}</label><select id={id+'-country'} autoComplete="country" value={value.country} onChange={e=>changeCountry(e.target.value)}>{addressCountries.map(code=><option key={code} value={code}>{countryName(code)}</option>)}</select></div>
  {br?<label className="field">{business?'UF':'UF de atuação'}<select required={required} value={value.uf} onChange={e=>edit({uf:e.target.value,municipality_id:''})}><option value="">Selecione a UF</option>{brazilStates.map(uf=><option key={uf}>{uf}</option>)}</select></label>:<label className="field">{ar?'Província ou Cidade Autônoma':'Estado, província ou região'}<input required={required} value={value.address_region} maxLength={120} autoComplete="address-level1" onChange={e=>edit({address_region:e.target.value})}/></label>}
  {ar&&<button type="button" className="button" disabled={busy} onClick={()=>void lookup('province')}>Sugerir província</button>}
  <label className="field">{ar?'Localidade':business?'Cidade':br?'Município de atuação':'Cidade de atuação'}<input id={id} data-city-field required={required} maxLength={120} autoComplete="address-level2" list={br&&business?id+'-cities':undefined} value={value.city} onChange={e=>changeCity(e.target.value)}/></label>
  {br&&business&&<><datalist id={id+'-cities'}>{municipalityHints.map(row=><option key={row.id} value={row.name} label={row.uf+' · IBGE '+row.id}/>)}</datalist><small className="field-help">{value.municipality_id?`Município IBGE ${value.municipality_id}`:'A cidade também pode ser informada manualmente.'}</small></>}
  {ar&&<><label className="field">Pesquisar localidade<input type="search" maxLength={120} value={localityQuery} onChange={e=>{invalidate();setLocalityQuery(e.target.value)}}/></label><button type="button" className="button" disabled={busy} onClick={()=>void lookup('locality')}>Buscar localidade</button></>}
  {(!business||streetLookup)&&<>
   <label className="field">{br?'CEP':ar?'Código postal argentino (CPA)':'Código postal'}<input ref={postalInput} autoComplete="postal-code" inputMode={br?'numeric':undefined} maxLength={br?9:24} value={value.postal_code} onChange={e=>edit({postal_code:br||ar?postalCode(value.country,e.target.value):e.target.value})} onBlur={()=>{const code=postalCode(value.country,value.postal_code);if(code!==value.postal_code)edit({postal_code:code})}}/></label>
   {br&&<button type="button" className="button" disabled={busy} onClick={()=>void lookup('postal')}>Sugerir endereço pelo CEP</button>}
   {ar&&<small className="field-help">Exemplo de CPA: C1000ABC. O código antigo de quatro dígitos também pode ser mantido. <a href="https://www.correoargentino.com.ar/formularios/cpa" target="_blank" rel="noreferrer">Consultar CPA no Correo Argentino</a></small>}
  </>}
  {streetLookup&&<>
   <label className="field">Logradouro<input autoComplete="address-line1" maxLength={300} value={value.street} onChange={e=>edit({street:e.target.value},requestedKind.current!=='postal')}/></label>
   <label className="field">Número<input maxLength={32} value={value.number} onChange={e=>edit({number:e.target.value})}/></label>
   {ar&&<label className="field">Pesquisar rua e número da sede<input type="search" maxLength={220} placeholder="Ex.: Calle San Martín 100" value={streetQuery} onChange={e=>{invalidate();setStreetQuery(e.target.value)}}/></label>}
   {(br||ar)&&<button type="button" className="button" disabled={busy} onClick={()=>void lookup('street')}>{br?'Buscar CEP pelo logradouro':'Sugerir endereço da sede'}</button>}
   <label className="field">Bairro<input autoComplete="address-level3" value={value.district} onChange={e=>edit({district:e.target.value},false)}/></label>
   <label className="field">Complemento<input autoComplete="address-line2" value={value.complement??''} onChange={e=>edit({complement:e.target.value},false)}/></label>
   <label className="field">Link de localização (opcional)<input type="url" value={value.location_url??''} onChange={e=>edit({location_url:e.target.value},false)}/></label>
  </>}
  {ar&&<small className="field-help">Fonte das sugestões: <a href="https://www.argentina.gob.ar/georef" target="_blank" rel="noreferrer">Servicio Georef – argentina.gob.ar/georef</a>.</small>}
  {notice&&<p role="status" className="field-help">{notice}</p>}
  {results&&<ul aria-label="Sugestões de localização">{results.rows.map((row,index)=><li key={row.label+index}><button type="button" className="button" onClick={()=>apply(row)}>{row.label}</button></li>)}</ul>}
 </>
}
