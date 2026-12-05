import{useEffect,useRef,useState}from'react'
import{createPortal}from'react-dom'
import type{SupabaseClient}from'@supabase/supabase-js'
import{CircleHelp,Search,Menu,ChevronDown,ArrowUpRight}from'lucide-react'
import{Dialog}from'./ui'
import{hasUnsavedEdits}from'./workflow-form'
import{tourSteps,tourVersion,type TourCapabilities,type TourOutcome}from'./product-tour-content'
import{useTourSpotlight}from'./product-tour-spotlight'
import './product-tour.css'

type Saved={status:TourOutcome;pending:boolean}
const terminal=(v:unknown):v is TourOutcome=>v==='skipped'||v==='completed'
function read(key:string):Saved|undefined{try{const value=JSON.parse(localStorage.getItem(key)||'null');return terminal(value?.status)?{status:value.status,pending:value.pending===true}:undefined}catch{return undefined}}
function write(key:string,value:Saved){try{const old=read(key);localStorage.setItem(key,JSON.stringify(old?.status==='completed'&&value.status==='skipped'?old:value))}catch{/* Server persistence remains authoritative. */}}

/** No record navigation or business writes while explaining the interface. */
export function ProductTour({client,userId,workspace,capabilities,automaticAllowed,onGuide}:{client:SupabaseClient;userId:string;workspace:string;capabilities:TourCapabilities;automaticAllowed:boolean;onGuide:()=>void}){
 const storageKey='hub-product-tour:'+tourVersion+':'+userId
 const[status,setStatus]=useState<'loading'|'unseen'|TourOutcome|'unavailable'>('loading'),[open,setOpen]=useState(false),[step,setStep]=useState(0),[notice,setNotice]=useState('')
 const manual=useRef(false),live=useRef(true),heading=useRef<HTMLHeadingElement>(null)
 const steps=tourSteps(capabilities),current=steps[step]??steps[0],last=step===steps.length-1
 const cutout=useTourSpotlight(open,current.anchor,heading)
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[])
 useEffect(()=>{
  let active=true,inFlight=false
  async function sync(){
   if(inFlight)return;inFlight=true
   try{
    const pending=read(storageKey)
    if(pending?.pending){const result=await client.rpc('hub_set_product_tour',{version:tourVersion,outcome:pending.status});if(!result.error&&terminal(result.data?.status))write(storageKey,{status:result.data.status,pending:false})}
    const result=await client.rpc('hub_product_tour',{version:tourVersion});if(!active)return
    const value=result.data?.status
    if(!result.error&&(terminal(value)||value==='unseen')){
     const local=read(storageKey);setStatus(local?.pending?local.status:value)
     if(terminal(value)){write(storageKey,{status:value,pending:false});if(!manual.current)setOpen(false)}
    }else setStatus(read(storageKey)?.status??'unavailable')
   }catch{if(active)setStatus(read(storageKey)?.status??'unavailable')}
   finally{inFlight=false}
  }
  const changed=(event:StorageEvent)=>{if(event.key!==storageKey)return;const value=read(storageKey);if(value){setStatus(value.status);if(!manual.current)setOpen(false)}}
  void sync();window.addEventListener('focus',sync);window.addEventListener('online',sync);window.addEventListener('storage',changed)
  return()=>{active=false;window.removeEventListener('focus',sync);window.removeEventListener('online',sync);window.removeEventListener('storage',changed)}
 },[client,storageKey])
 useEffect(()=>{
  if(status!=='unseen'||!automaticAllowed||open||!workspace||!userId)return
  const show=()=>{
   const focused=document.activeElement
   if(document.querySelector('dialog[open],[role="dialog"],.draft-recovery')||focused?.matches('input,textarea,select')||Array.from(document.querySelectorAll<HTMLFormElement>('main form')).some(hasUnsavedEdits))return
   manual.current=false;setStep(0);setOpen(true)
  }
  const timer=window.setTimeout(show,900)
  document.addEventListener('focusout',show)
  return()=>{clearTimeout(timer);document.removeEventListener('focusout',show)}
 },[status,automaticAllowed,open,workspace,userId])
 useEffect(()=>{
  if(!open)return
  heading.current?.focus({preventScroll:true})
  const dialog=heading.current?.closest('dialog')
  if(dialog)dialog.scrollTop=0
 },[open,current.id])
 async function finish(outcome:TourOutcome,guide=false){
  setOpen(false);setStatus(outcome);write(storageKey,{status:outcome,pending:true})
  if(guide)onGuide()
  try{
   const result=await client.rpc('hub_set_product_tour',{version:tourVersion,outcome})
   if(result.error||!terminal(result.data?.status))throw Error()
   write(storageKey,{status:result.data.status,pending:false})
   if(live.current){setStatus(result.data.status);setNotice(outcome==='completed'?'Orientação concluída. Você pode reabrir pela Ajuda.':'Orientação pulada. Você pode reabrir pela Ajuda.')}
  }catch{if(live.current)setNotice('Você pode continuar. Não foi possível sincronizar a orientação; tentaremos ao recuperar a conexão. Neste navegador, ela já está dispensada.')}
 }
 return <>
  <button type="button" data-tour-anchor="ajuda" onClick={()=>{manual.current=true;setStep(0);setNotice('');setOpen(true)}}><CircleHelp size={17} aria-hidden="true"/><span>Conhecer o portal</span></button>
  {notice&&createPortal(<div className="product-tour-notice" role="status"><span>{notice}</span><button type="button" className="text-button" onClick={()=>setNotice('')}>Dispensar mensagem</button></div>,document.body)}
  {open&&createPortal(<>
   <div className="product-tour-shade" data-tour-area={current.anchor==='header'?'header':'navigation'} aria-hidden="true">{cutout&&<div className="product-tour-cutout" style={{left:cutout.left,top:cutout.top,width:cutout.right-cutout.left,height:cutout.bottom-cutout.top}}/>}</div>
   <Dialog title="Conheça o portal" onClose={()=>void finish('skipped')}>
   <div className="dialog-body product-tour-body">
    <p className="product-tour-progress">Passo {step+1} de {steps.length}</p>
    <h3 ref={heading} tabIndex={-1} aria-describedby="product-tour-description">{current.title}</h3>
    <p id="product-tour-description">{current.body}</p>
    <figure className="product-tour-location">
     <div className={'product-tour-preview '+(current.anchor==='header'?'is-header':'')} aria-hidden="true">
      {current.anchor==='header'?<><span className="product-tour-preview-context"><Menu size={15}/> Decifaz Hub</span><span className="product-tour-preview-target"><Search size={16}/> Buscar <kbd>Ctrl K</kbd></span></>:<>
       <span className="product-tour-preview-context">{current.path[0]} <ChevronDown size={15}/></span>
       <span className="product-tour-preview-target">{current.path[1]} <ArrowUpRight size={16}/></span>
      </>}
     </div>
     <figcaption>Onde encontrar <span>{current.path.join(' → ')}</span></figcaption>
    </figure>
    <p className="product-tour-hint">{current.hint}</p>
   </div>
   <div className="dialog-foot product-tour-actions">
    <button type="button" className="button" onClick={()=>void finish('skipped')}>Pular tour</button>
    <div className="actions">{step>0&&<button type="button" className="button" onClick={()=>setStep(v=>v-1)}>Anterior</button>}<button type="button" className="button primary" onClick={()=>last?void finish('completed'):setStep(v=>v+1)}>{last?'Concluir tour':'Próximo'}</button></div>
    {last&&<button type="button" className="text-button product-tour-guide" onClick={()=>void finish('completed',true)}>Concluir e abrir o guia de início</button>}
   </div>
  </Dialog></>,document.body)}
 </>
}
