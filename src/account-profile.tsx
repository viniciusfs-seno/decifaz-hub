import{useEffect,useRef,useState,type FormEvent}from'react'
import type{Session,SupabaseClient}from'@supabase/supabase-js'
import{Camera,Check,ArrowLeft,UserRound}from'lucide-react'
import{WorkflowForm,hasUnsavedEdits}from'./workflow-form'
import{Field}from'./ui'
import{AddressLocation}from'./address-location'
import{countryName,validPostal}from'./address-lookup'
import{AccessFrame}from'./account-layout'
import{internationalPhone,brazilianPhone}from'./brazilian-contact'

export type AccountProfileRecord={full_name:string;phone:string;work_uf:string;work_country?:string;work_region?:string;work_postal_code?:string;work_city:string;work_area:string;work_address:string;avatar_path:string;revision:number;completed_at:string;updated_at:string}
export function AccountProfile({client,session,initial,required,saved,leave,close}:{client:SupabaseClient;session:Session;initial:AccountProfileRecord|null;required:boolean;saved:()=>void;leave:()=>void;close?:()=>void}){
 const[step,setStep]=useState(0),[draft,setDraft]=useState(()=>({full_name:initial?.full_name??'',phone:initial?.phone??'',work_uf:initial?.work_uf??'',work_country:initial?.work_country??'BR',work_region:initial?.work_region??'',work_postal_code:initial?.work_postal_code??'',work_city:initial?.work_city??'',work_area:initial?.work_area??'',work_address:initial?.work_address??''})),[file,setFile]=useState<Blob>(),[preview,setPreview]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[conflict,setConflict]=useState<AccountProfileRecord>(),[revision,setRevision]=useState(initial?.revision??0),[avatar,setAvatar]=useState(initial?.avatar_path??'')
 const panel=useRef<HTMLDivElement>(null),uploadPath=useRef(''),photoRequest=useRef(0)
 const focusTarget=useRef('legend'),[focusRevision,setFocusRevision]=useState(0)
 function navigate(next:number,selector='legend'){focusTarget.current=selector;setStep(next);setFocusRevision(value=>value+1)}
 useEffect(()=>{let current=true;const sequence=photoRequest.current;if(avatar)void client.storage.from('hub-profile-photos').createSignedUrl(avatar,600).then(r=>{if(current&&r.data&&sequence===photoRequest.current)setPreview(r.data.signedUrl)});return()=>{current=false}},[client,avatar])
 useEffect(()=>()=>{photoRequest.current++},[])
 useEffect(()=>{const frame=requestAnimationFrame(()=>{panel.current?.querySelector<HTMLElement>('fieldset:not([hidden]) '+focusTarget.current)?.focus();focusTarget.current='legend'});return()=>cancelAnimationFrame(frame)},[step,focusRevision])
 useEffect(()=>()=>{if(preview.startsWith('blob:'))URL.revokeObjectURL(preview)},[preview])
 async function choosePhoto(input:File|undefined){
  if(!input)return;const request=++photoRequest.current;setError('')
  if(!['image/jpeg','image/png','image/webp'].includes(input.type)||input.size>5242880){setError('Escolha uma foto JPG, PNG ou WebP com até 5 MB.');return}
  try{
   const bitmap=await createImageBitmap(input),canvas=document.createElement('canvas');canvas.width=512;canvas.height=512
   const context=canvas.getContext('2d');if(!context){bitmap.close();throw Error()}
   const side=Math.min(bitmap.width,bitmap.height);context.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,512,512);bitmap.close()
   const photo=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error()),'image/jpeg',.88))
   if(request!==photoRequest.current)return
   setFile(photo);uploadPath.current='';setPreview(URL.createObjectURL(photo))
  }catch{if(request===photoRequest.current)setError('Não foi possível ler essa imagem. Escolha outra foto; os demais campos foram preservados.')}
 }
 function update(key:keyof typeof draft,value:string){setDraft(current=>({...current,[key]:value}));setError('')}
 function exit(action:()=>void){const form=panel.current?.querySelector('form');if(form&&hasUnsavedEdits(form)&&!window.confirm('Sair sem salvar o cadastro? Os dados desta edição serão descartados.'))return;action()}
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setError('')
  if(step===0){if(!file&&!avatar){setError('Escolha sua foto para continuar.');panel.current?.querySelector<HTMLInputElement>('input[type=file]')?.focus();return}navigate(1);return}
  const raw=draft.phone.trim();const phone=raw.startsWith('+')?internationalPhone(raw):brazilianPhone(raw)?.e164
  if(!phone||draft.work_country!=='BR'&&!raw.startsWith('+')){navigate(1,'input[type=tel]');setError('Informe o telefone com DDD. Para números internacionais, comece com + e o código do país.');return}
  if(!validPostal(draft.work_country,draft.work_postal_code)){navigate(1,'input[autocomplete=postal-code]');setError('Confira o formato do código postal.');return}
  if(step===1){navigate(2);return}
  if(!draft.full_name.trim().match(/^\S+\s+\S+/)||(draft.work_country==='BR'?!draft.work_uf:!draft.work_region.trim())||!draft.work_city.trim()||!draft.work_area.trim()){
   navigate(!draft.full_name.trim().match(/^\S+\s+\S+/)?0:1,'input:invalid,select:invalid,textarea:invalid');setError('Confira os campos indicados antes de salvar.');return
  }
  setBusy(true)
  try{
   let object=avatar
   if(file){
    if(!uploadPath.current)uploadPath.current=session.user.id+'/'+crypto.randomUUID()+'.jpg'
    const result=await client.storage.from('hub-profile-photos').upload(uploadPath.current,file,{contentType:'image/jpeg',upsert:false})
    if(result.error&&String(result.error.statusCode)!=='409')throw Error('Não foi possível enviar a foto. Sua edição foi preservada; tente novamente.')
    object=uploadPath.current
   }
   const result=await client.rpc('hub_save_my_profile',{expected_revision:revision,body:{...draft,phone,avatar_path:object}})
   if(result.error)throw Error('Não foi possível salvar. Confira os campos e sua sessão e tente novamente; a edição foi mantida.')
   if(result.data.status==='conflict'){setConflict(result.data.current);setError('Seu perfil mudou em outra sessão. Confira os dados atuais antes de salvar sua edição.');return}
   setAvatar(object);setFile(undefined);saved()
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <AccessFrame title={required?'Complete seu cadastro':'Meu cadastro'} description={required?'Antes de entrar, apresente-se à equipe e informe sua região de atuação.':'Mantenha sua identificação e seu local de trabalho atualizados.'}>
 <ol className="profile-progress" aria-label="Etapas do cadastro">{['Sua identificação','Contato e atuação','Conferir e salvar'].map((label,index)=><li key={label} aria-current={step===index?'step':undefined}><span aria-hidden="true">{step>index?<Check size={16}/>:index+1}</span>{label}</li>)}</ol>
 <div ref={panel}><WorkflowForm className="profile-form" onSubmit={submit} aria-busy={busy}>
 <fieldset hidden={step!==0} disabled={step!==0||busy}><legend tabIndex={-1}>Como a equipe vai reconhecer você</legend><div className="profile-photo">{preview?<img src={preview} alt="Prévia da sua foto de perfil"/>:<UserRound size={44} aria-hidden="true"/>}<label><Camera size={18} aria-hidden="true"/>Selecionar foto<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto de perfil" onChange={e=>void choosePhoto(e.target.files?.[0])}/></label></div><p className="field-help">Use uma foto sua, JPG, PNG ou WebP, com até 5 MB. A imagem é recortada para o perfil e seus metadados são removidos.</p><label>Nome completo<input required autoComplete="name" maxLength={120} pattern="\S+\s+\S+.*" title="Informe nome e sobrenome." value={draft.full_name} onChange={e=>update('full_name',e.target.value)}/></label><p className="field-help">O nome de exibição definido pela Administração em cada espaço será preservado.</p></fieldset>
 <fieldset hidden={step!==1} disabled={step!==1||busy}><legend tabIndex={-1}>Contato e local de atuação</legend><Field label={draft.work_country==='BR'?'Telefone com DDD':'Telefone com código do país'} required type="tel" value={draft.phone} on={value=>update('phone',value)} autoComplete="tel" help={draft.work_country==='AR'?'Para a Argentina, informe +54, seguido do código de área e número.':'Para números internacionais, comece com + e o código do país.'}/><AddressLocation required identity={session.user.id} value={{country:draft.work_country,uf:draft.work_uf,address_region:draft.work_region,city:draft.work_city,postal_code:draft.work_postal_code,street:'',number:'',district:'',municipality_id:''}} onChange={patch=>{setDraft(current=>({...current,work_country:patch.country??current.work_country,work_uf:patch.uf??current.work_uf,work_region:patch.address_region??current.work_region,work_city:patch.city??current.work_city,work_postal_code:patch.postal_code??current.work_postal_code}));setError('')}}/><Field label="Bairros ou regiões de atuação" required type="area" value={draft.work_area} on={value=>update('work_area',value)} help="Indique onde você fará a prospecção. Exemplo: Centro, Aldeota e Meireles."/><Field label="Endereço ou ponto de referência" type="area" value={draft.work_address} on={value=>update('work_address',value)} help="Opcional. Use um endereço profissional ou referência útil para a equipe; não é necessário informar sua residência."/></fieldset>
 <fieldset hidden={step!==2} disabled={step!==2||busy}><legend tabIndex={-1}>Confira seu perfil de trabalho</legend><dl className="profile-review"><div><dt>Nome</dt><dd>{draft.full_name}</dd></div><div><dt>Telefone</dt><dd>{draft.phone}</dd></div><div><dt>Atuação</dt><dd>{[draft.work_city,draft.work_uf||draft.work_region,countryName(draft.work_country),draft.work_postal_code].filter(Boolean).join(' · ')}<br/>{draft.work_area}</dd></div>{draft.work_address&&<div><dt>Referência</dt><dd>{draft.work_address}</dd></div>}</dl><p className="field-help">A Administração do seu espaço poderá consultar esses dados para organizar a prospecção. Seus papéis e vínculos permanecem os mesmos.</p></fieldset>
 {conflict&&<aside className="access-feedback"><h2>Perfil salvo na outra sessão</h2><p>{conflict.full_name} · {conflict.phone} · {[conflict.work_city,conflict.work_uf||conflict.work_region,countryName(conflict.work_country??'BR')].filter(Boolean).join(' · ')} · {conflict.work_area}</p><button type="button" className="button" onClick={()=>{setRevision(conflict.revision);setConflict(undefined);setError('Confira sua seleção antes de salvar novamente.')}}>Conferi os dados atuais; manter minha edição para revisar</button></aside>}
 {error&&<p role="alert" className="access-feedback error">{error}</p>}
 <div className="profile-actions">{step>0&&<button type="button" className="button" disabled={busy} onClick={()=>{setStep(x=>x-1);setError('')}}><ArrowLeft size={16}/>Voltar</button>}<button className="button primary" disabled={busy||Boolean(conflict)}>{busy?'Salvando cadastro…':step<2?'Continuar':required?'Concluir cadastro e entrar':'Salvar meu cadastro'}</button></div>
 </WorkflowForm></div><div className="actions">{close&&<button className="text-button" onClick={()=>exit(close)}>Voltar ao Hub</button>}<button className="text-button" onClick={()=>exit(leave)}>Sair desta conta</button></div>
 </AccessFrame>
}
