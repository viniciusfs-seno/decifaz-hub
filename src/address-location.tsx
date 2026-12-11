import {normalizeOption} from './search-select'
import {useEffect,useId,useRef,useState} from 'react'
import {addressCountries,argentinaProvinces,brazilStates,countryName,postalCode,searchAddress,fillSuggestion,validPostal,type AddressFields,type AddressSuggestion,type LookupKind,type FieldVersions} from './address-lookup'

type Municipality={id:string;name:string;uf:string}
type Versions=FieldVersions
type Props={value:AddressFields;onChange:(patch:Partial<AddressFields>)=>void;required?:boolean;business?:boolean;streetLookup?:boolean;identity?:string}
const suggestionKeys=['city','uf','address_region','postal_code','street','number','district'] as const
const typingDelay=400
const addressFieldNames={city:'Cidade',uf:'UF',address_region:'Região',postal_code:'Código postal',street:'Logradouro',number:'Número',district:'Bairro'}

export function AddressLocation({value,onChange,required,business,streetLookup,identity}:Props){
 const id=useId(),[cities,setCities]=useState<Municipality[]>([]),[notice,setNotice]=useState(''),[noticeKind,setNoticeKind]=useState<LookupKind>(),[busy,setBusy]=useState(false)
 const [results,setResults]=useState<{kind:LookupKind;rows:AddressSuggestion[];snapshot:AddressFields;edits:Versions;identity?:string}|null>(null)
 const [streetQuery,setStreetQuery]=useState(''),[replacement,setReplacement]=useState<{suggestion:AddressSuggestion;keys:typeof suggestionKeys[number][]}|null>(null)
 const active=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),requestedKind=useRef<LookupKind|null>(null),postalInput=useRef<HTMLInputElement>(null),latest=useRef({value,onChange,identity}),cityList=useRef<Municipality[]>([]),dormant=useRef<Record<string,AddressFields>>({}),edits=useRef<Versions>({})
 latest.current={value,onChange,identity};cityList.current=cities
 const br=value.country==='BR',ar=value.country==='AR'
 useEffect(()=>{if(!br)return;let mounted=true;void fetch(import.meta.env.BASE_URL+'referencias/municipios-ibge.json').then(r=>r.ok?r.json():[]).then(data=>{if(mounted&&Array.isArray(data))setCities(data)}).catch(()=>{});return()=>{mounted=false}},[br])
 useEffect(()=>{dormant.current={};edits.current={};setBusy(false);setResults(null);setNotice('');setStreetQuery('');return()=>{clearTimeout(timer.current);active.current?.abort();active.current=null}},[identity])
 useEffect(()=>{postalInput.current?.setCustomValidity(validPostal(value.country,postalCode(value.country,value.postal_code))?'':'Confira o código postal para o país selecionado.')},[value.country,value.postal_code])
 function invalidate(){clearTimeout(timer.current);active.current?.abort();active.current=null;setBusy(false);setResults(null);setReplacement(null);setNotice('')}
 // Uses the latest onChange so that patches applied after an await do not overwrite newer form state.
 function edit(patch:Partial<AddressFields>,queryChanged=true){
  if(queryChanged)invalidate()
  for(const key of Object.keys(patch) as (keyof AddressFields)[])edits.current[key]=(edits.current[key]??0)+1
  latest.current.onChange(patch)
 }
 // Recording the kind at scheduling time keeps a pending CEP lookup alive while the street is edited.
 function schedule(kind:LookupKind){clearTimeout(timer.current);requestedKind.current=kind;timer.current=setTimeout(()=>void lookup(kind),typingDelay)}
 function changeCountry(country:string){
  dormant.current[value.country]=value;setStreetQuery('')
  edit(dormant.current[country]??{country,city:'',uf:'',address_region:'',postal_code:'',street:'',number:'',district:'',municipality_id:'',complement:'',location_url:''})
 }
 function changeCity(city:string){
  if(!br){edit({city,municipality_id:''});if(ar&&city.trim().length>=3)schedule('locality');return}
  const matches=cities.filter(row=>row.name.localeCompare(city,'pt-BR',{sensitivity:'base'})===0&&(!value.uf||row.uf===value.uf))
  edit(matches.length===1?{city:matches[0].name,uf:matches[0].uf,municipality_id:matches[0].id}:{city,municipality_id:''})
 }
 function changePostal(input:string){
  const code=br||ar?postalCode(value.country,input):input
  edit({postal_code:code})
  if(br&&/^\d{8}$/.test(code.replace('-','')))schedule('postal')
 }
 function municipality(suggestion:AddressSuggestion,city:string,uf:string){
  const chosen=suggestion.fields.municipality_id
  return business&&chosen&&cityList.current.some(row=>row.id===chosen&&row.name===city&&row.uf===uf)?chosen:''
 }
 async function lookup(kind:LookupKind){
  invalidate()
  const controller=new AbortController(),snapshot={...latest.current.value},versions={...edits.current}
  const query=kind==='street'&&snapshot.country==='AR'&&streetQuery.trim()?{...snapshot,street:streetQuery.trim(),number:''}:snapshot
  active.current=controller;requestedKind.current=kind;setNoticeKind(kind);setBusy(true)
  setNotice(kind==='postal'?'Consultando o CEP…':'Consultando sugestões…')
  const timeout=setTimeout(()=>controller.abort(),6000)
  try{
   const rows=await searchAddress(kind,query,controller.signal)
   const now=latest.current
   if(active.current!==controller||now.identity!==identity||now.value.country!==snapshot.country)return
   if(controller.signal.aborted)throw new Error('Tempo de consulta esgotado.')
   if(kind==='postal'&&rows.length){
    // UF and city come straight from the CEP; street and district stay as a suggestion to confirm.
    const [first]=rows,patch=fillSuggestion(first,['uf','city'],snapshot,versions,now.value,edits.current)
    const city=patch.city??now.value.city,uf=patch.uf??now.value.uf,ibge=municipality(first,city,uf)
    if(ibge&&ibge!==now.value.municipality_id)patch.municipality_id=ibge
    if(Object.keys(patch).length)edit(patch,false)
    const rest=rows.filter(row=>Boolean(streetLookup&&row.fields.street||row.fields.city!==city||row.fields.uf!==uf))
    setResults(rest.length?{kind,rows:rest,snapshot:{...snapshot,...patch},edits:{...edits.current},identity}:null)
    const differs=first.fields.city&&(first.fields.city!==city||first.fields.uf!==uf)
    setNotice([patch.uf||patch.city?`Preenchido pelo CEP: ${[patch.uf&&'UF',patch.city&&'cidade'].filter(Boolean).join(' e ')}.`:differs?`O CEP indica ${first.fields.city} · ${first.fields.uf}. Mantivemos a UF e a cidade informadas.`:'CEP confirmado.',rest.length?'Escolha o endereço sugerido para completar logradouro e bairro.':''].filter(Boolean).join(' '))
    return
   }
   setResults(rows.length?{kind,rows,snapshot,edits:versions,identity}:null)
   setNotice(rows.length?'Escolha uma sugestão para aplicar.':kind==='postal'?'CEP não encontrado. Confira os dígitos ou preencha manualmente.':'Nenhuma sugestão encontrada. Preencha manualmente.')
  }catch(error){
   if(active.current===controller){
    const help=error instanceof Error&&/^(Informe|Digite)/.test(error.message)?error.message:''
    const cause=controller.signal.aborted?'A consulta demorou demais.':error instanceof TypeError?'Falha de conexão com o serviço.':'Serviço indisponível.'
    setNotice(help||((kind==='postal'?'CEP indisponível. ':'Consulta indisponível. ')+cause+' Tente novamente ou preencha manualmente.'))
   }
  }finally{clearTimeout(timeout);if(active.current===controller){active.current=null;setBusy(false)}}
 }
 function conflicts(suggestion:AddressSuggestion){
  return suggestionKeys.filter(key=>{
   const previous=latest.current.value[key],next=suggestion.fields[key]
   return next&&previous&&previous!==next&&results?.edits[key]===edits.current[key]&&!(key==='city'&&results?.kind==='locality')
  })
 }
 function apply(suggestion:AddressSuggestion,replace=false){
  const current=latest.current.value
  if(!results||results.identity!==identity||results.snapshot.country!==current.country)return
  const changed=conflicts(suggestion)
  if(changed.length&&!replace){setReplacement({suggestion,keys:changed});return}
  const scope=results.kind==='postal'&&!streetLookup?(['city','uf'] as const):suggestionKeys
  const replaceKeys=replace?changed:results.kind==='locality'?(['city'] as const):[]
  const patch=fillSuggestion(suggestion,scope,results.snapshot,results.edits,current,edits.current,replaceKeys)
  const ibge=br?municipality(suggestion,patch.city??current.city,patch.uf??current.uf):''
  if(ibge)patch.municipality_id=ibge
  edit(patch);setNotice(Object.keys(patch).length?replace?'Endereço atualizado com os dados confirmados.':'Sugestões aplicadas aos campos vazios.':'Os campos preenchidos foram preservados. Você pode editá-los manualmente.')
 }
 const municipalityHints=br?cities.filter(row=>(!value.uf||row.uf===value.uf)&&value.city.length>=2&&normalizeOption(row.name).includes(normalizeOption(value.city))).slice(0,40):[]
 function suggestions(kind:LookupKind){
  if(results?.kind!==kind)return null
  return <div className="address-suggestions">
  <ul aria-label="Sugestões de localização">{results.rows.map((row,index)=><li key={row.label+index}><button type="button" className="button" onClick={()=>apply(row)}>{row.label}</button></li>)}</ul>
  {replacement&&<section aria-label="Conferir alterações do endereço"><p>Revise os dados sugeridos antes de substituir.</p><ul>{replacement.keys.map(key=><li key={key}>{addressFieldNames[key]}: {value[key]} → {replacement.suggestion.fields[key]}</li>)}</ul><button type="button" className="button" onClick={()=>apply(replacement.suggestion,true)}>Confirmar endereço sugerido</button><button type="button" className="text-button" onClick={()=>setReplacement(null)}>Manter dados informados</button></section>}
  </div>
 }
 return <>
  <div className="field"><label htmlFor={id+'-country'}>{business?'País':'País de atuação'}</label><select id={id+'-country'} autoComplete="country" value={value.country} onChange={e=>changeCountry(e.target.value)}>{addressCountries.map(code=><option key={code} value={code}>{countryName(code)}</option>)}</select></div>
  {br?<label className="field">{business?'UF':'UF de atuação'}<select required={required} value={value.uf} onChange={e=>edit({uf:e.target.value,municipality_id:''})}><option value="">Selecione a UF</option>{brazilStates.map(uf=><option key={uf}>{uf}</option>)}</select></label>:<label className="field">{ar?'Província ou Cidade Autônoma':'Estado, província ou região'}<input required={required} value={value.address_region} maxLength={120} autoComplete="address-level1" list={ar?id+'-provinces':undefined} onChange={e=>edit({address_region:e.target.value})}/></label>}
  {ar&&<datalist id={id+'-provinces'}>{argentinaProvinces.map(name=><option key={name} value={name}/>)}</datalist>}
  <label className="field">{ar?'Localidade':business?'Cidade':br?'Município de atuação':'Cidade de atuação'}<input id={id} data-city-field required={required} maxLength={120} autoComplete="address-level2" list={br?id+'-cities':undefined} value={value.city} onChange={e=>changeCity(e.target.value)}/></label>
  {br&&<><datalist id={id+'-cities'}>{municipalityHints.map(row=><option key={row.id} value={row.name} label={row.uf+(business?' · IBGE '+row.id:'')}/>)}</datalist>{business&&<small className="field-help">{value.municipality_id?`Município IBGE ${value.municipality_id}`:'A cidade também pode ser informada manualmente.'}</small>}</>}
  {ar&&<small className="field-help">Digite ao menos três letras da localidade para ver sugestões.</small>}
  {suggestions('locality')}
  {(!business||streetLookup)&&<>
   <label className="field">{br?'CEP':ar?'Código postal argentino (CPA)':'Código postal'}<input ref={postalInput} autoComplete="postal-code" inputMode={br?'numeric':undefined} maxLength={br?9:24} value={value.postal_code} onChange={e=>changePostal(e.target.value)} onBlur={()=>{const code=postalCode(value.country,value.postal_code);if(code!==value.postal_code)edit({postal_code:code},false)}}/></label>
   {br&&<><small className="field-help">A consulta começa após os oito dígitos. Você pode editar o endereço manualmente.</small><button type="button" className="button" disabled={busy} onClick={()=>void lookup('postal')}>Consultar CEP</button>{noticeKind==='postal'&&notice&&<p role="status" className="field-help">{notice}</p>}{suggestions('postal')}</>}
   {ar&&<small className="field-help">Exemplo de CPA: C1000ABC. O código antigo de quatro dígitos também pode ser mantido. <a href="https://www.correoargentino.com.ar/formularios/cpa" target="_blank" rel="noreferrer">Consultar CPA no Correo Argentino</a></small>}
  </>}
  {streetLookup&&<>
   <label className="field">Logradouro<input autoComplete="address-line1" maxLength={300} value={value.street} onChange={e=>edit({street:e.target.value},requestedKind.current!=='postal')}/></label>
   <label className="field">Número<input maxLength={32} value={value.number} onChange={e=>edit({number:e.target.value})}/></label>
   {ar&&<label className="field">Pesquisar rua e número da sede<input type="search" maxLength={220} placeholder="Ex.: Calle San Martín 100" value={streetQuery} onChange={e=>{invalidate();setStreetQuery(e.target.value)}}/></label>}
   {(br||ar)&&<button type="button" className="button" disabled={busy} onClick={()=>void lookup('street')}>{br?'Buscar CEP pelo logradouro':'Sugerir endereço da sede'}</button>}
   {suggestions('street')}
   <label className="field">Bairro<input autoComplete="address-level3" value={value.district} onChange={e=>edit({district:e.target.value},false)}/></label>
   <label className="field">Complemento<input autoComplete="address-line2" value={value.complement??''} onChange={e=>edit({complement:e.target.value},false)}/></label>
   <label className="field">Link de localização (opcional)<input type="url" value={value.location_url??''} onChange={e=>edit({location_url:e.target.value},false)}/></label>
  </>}
  {ar&&<small className="field-help">Fonte das sugestões: <a href="https://www.argentina.gob.ar/georef" target="_blank" rel="noreferrer">Servicio Georef – argentina.gob.ar/georef</a>.</small>}
  {notice&&noticeKind!=='postal'&&<p role="status" className="field-help">{notice}</p>}
 </>
}
