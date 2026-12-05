import {countryName} from './address-lookup'
import{useEffect,useState}from'react'
import type{SupabaseClient}from'@supabase/supabase-js'
import type{AccountProfileRecord}from'./account-profile'

export function TeamAccountProfile({client,profile}:{client:SupabaseClient;profile:AccountProfileRecord|null}){
 const[open,setOpen]=useState(false),[photo,setPhoto]=useState(''),[failed,setFailed]=useState(false)
 useEffect(()=>{let current=true;if(open&&profile)void client.storage.from('hub-profile-photos').createSignedUrl(profile.avatar_path,300).then(result=>{if(current){setPhoto(result.data?.signedUrl??'');setFailed(Boolean(result.error))}});return()=>{current=false}},[client,open,profile?.avatar_path])
 return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>Cadastro e região de atuação</summary>{profile?<div className="team-account-profile">{photo&&<img src={photo} alt={'Foto de '+profile.full_name} width={72} height={72}/>}<dl><dt>Nome completo</dt><dd>{profile.full_name}</dd><dt>Telefone</dt><dd>{profile.phone}</dd><dt>Atuação</dt><dd>{[profile.work_city,profile.work_uf||profile.work_region,countryName(profile.work_country??'BR'),profile.work_postal_code].filter(Boolean).join(' · ')} · {profile.work_area}</dd>{profile.work_address&&<><dt>Referência profissional</dt><dd>{profile.work_address}</dd></>}</dl>{failed&&<p>Foto indisponível. Os dados de atuação continuam disponíveis.</p>}</div>:<p>Este integrante ainda não completou o cadastro. Será solicitado no próximo acesso após a ativação do novo fluxo.</p>}</details>
}
