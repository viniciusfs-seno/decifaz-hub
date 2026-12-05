import {AddressLocation} from './address-location'
import type {AddressFields} from './address-lookup'

export function LeadAddress({city,profile,on,compact=false,required=false,identity}:{compact?:boolean;required?:boolean;city:string;profile:Record<string,unknown>;on:(city:string,patch:Record<string,string>)=>void;identity?:string}){
 const read=(key:string)=>String(profile[key]??'')
 const country=read('country')||'BR',site=read('site_type')||'unknown',showDetails=!compact&&site!=='none'
 const value:AddressFields={country,city,uf:read('uf'),address_region:read('address_region'),postal_code:read('postal_code'),street:read('street'),number:read('number'),district:read('district'),municipality_id:read('municipality_id'),complement:read('complement'),location_url:read('location_url')}
 function update(fields:Partial<AddressFields>){
  const {city:nextCity,...patch}=fields
  const nextCountry=patch.country??country
  on(nextCity??city,{...patch,...('municipality_id' in fields||'city' in fields||'country' in fields?{municipality_mode:nextCountry==='BR'&&fields.municipality_id?'ibge':'manual'}:{})})
 }
 return <>
  {!compact&&<label className="field">Sede física<select value={site} onChange={e=>on(city,{site_type:e.target.value})}><option value="unknown">Ainda não informado</option><option value="physical">Tem sede física</option><option value="none">Sem sede física</option></select></label>}
  <AddressLocation business required={required} streetLookup={showDetails} value={value} onChange={update} identity={(identity??'new')+':'+site}/>
  {!compact&&<><label className="field">Região legada<input value={read('region')} onChange={e=>on(city,{region:e.target.value})}/></label><label className="field">Endereço ou localização — texto legado<textarea value={read('address')} onChange={e=>on(city,{address:e.target.value})}/></label><small className="field-help">O texto antigo é preservado. Número e complemento podem ser informados manualmente.</small></>}
 </>
}
