import {useEffect,useRef,useState} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {dateLabel} from './domain'
import {useViewState} from './view-state'
import type {SharedActivity} from './shared-operational'
import type {WorkspacePerson} from './workspace-people'
import {opportunityStages,opportunityStatuses,type Opportunity} from './opportunity-data'

export type CompanyOpportunityEntry={company:string;opportunity?:string}
type Row=Pick<Opportunity,'id'|'title'|'stage'|'status'|'owner_id'|'owner_legacy'|'primary_activity_id'>
type Props={
 client:SupabaseClient;workspace:string;company:string;revision:number
 focusId?:string;editable:boolean;people:WorkspacePerson[];activities:SharedActivity[]
 open:(entry:CompanyOpportunityEntry)=>void
}
const PAGE_SIZE=6
const activeStatuses=['active','waiting','paused']

export function CompanyOpportunities({client,workspace,company,revision,focusId,editable,people,activities,open}:Props){
 const [scope,setScope]=useViewState<'active'|'all'>('company-op-scope:'+company,'active'),[page,setPage]=useViewState('company-op-page:'+company,0),[retry,setRetry]=useState(0)
 const section=useRef<HTMLElement>(null),restored=useRef<string|undefined>(undefined)
 const [result,setResult]=useState<{key:string;rows:Row[];next:boolean;error?:boolean}>()
 const key=JSON.stringify([workspace,company,revision,scope,page,retry]),current=result?.key===key?result:undefined
 useEffect(()=>{
  let live=true
  let query=client.from('hub_opportunities').select('id,title,stage,status,owner_id,owner_legacy,primary_activity_id').eq('workspace_id',workspace).eq('lead_id',company)
  if(scope==='active')query=query.in('status',activeStatuses)
  void query.order('updated_at',{ascending:false}).order('id').range(page*PAGE_SIZE,(page+1)*PAGE_SIZE).then(({data,error})=>{
   if(live)setResult({key,rows:(data??[]).slice(0,PAGE_SIZE) as Row[],next:Boolean(data&&data.length>PAGE_SIZE),error:Boolean(error)})
  })
  return ()=>{live=false}
 },[client,workspace,company,scope,page,key])
 useEffect(()=>{
  if(!focusId||!current||restored.current===focusId)return
  const button=section.current?.querySelector<HTMLButtonElement>('[data-company-opportunity="'+CSS.escape(focusId)+'"]')
  if(button){button.focus();restored.current=focusId}
 },[current,focusId])
 return <section ref={section} className="card panel" aria-labelledby="company-opportunities-heading">
  <div className="row-between"><h2 id="company-opportunities-heading">Negócios</h2>
   {editable&&<button type="button" className="button primary" onClick={()=>open({company})}>Nova oportunidade desta empresa</button>}
  </div>
  <div className="segmented" role="group" aria-label="Oportunidades da empresa">
   <button type="button" className="button" aria-pressed={scope==='active'} onClick={()=>{setScope('active');setPage(0)}}>Em andamento</button>
   <button type="button" className="button" aria-pressed={scope==='all'} onClick={()=>{setScope('all');setPage(0)}}>Todas as situações</button>
  </div>
  {!current?<p role="status">Carregando negociações…</p>:current.error?<p role="alert">Não foi possível consultar as negociações. <button type="button" className="text-button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></p>:current.rows.length===0?<p>{scope==='active'?'Nenhuma negociação ativa. Consulte todas as situações para ver os ciclos anteriores.':'Nenhuma negociação nesta página.'}</p>:
   <ul className="report-records">{current.rows.map(row=>{
    const person=people.find(member=>member.id===row.owner_id)?.name||row.owner_legacy||'Sem responsável'
    const action=activities.find(item=>item.id===row.primary_activity_id&&item.lead_id===company)
    return <li key={row.id}>
     <strong><button type="button" className="text-button" data-company-opportunity={row.id} onClick={()=>open({company,opportunity:row.id})}>{row.title}</button></strong>
     <p>{opportunityStages[row.stage]} · {opportunityStatuses[row.status]} · {person}</p>
     {action&&<p>Próxima ação · {action.title}{action.due_on?' · '+dateLabel(action.due_on):''}</p>}
    </li>
   })}</ul>}
  {(page>0||current?.next)&&<nav className="pagination" aria-label="Páginas de negócios da empresa">
   <button type="button" className="button" disabled={page===0||!current} onClick={()=>setPage(value=>value-1)}>Anterior</button>
   <span>Página {page+1}</span>
   <button type="button" className="button" disabled={!current?.next} onClick={()=>setPage(value=>value+1)}>Próxima</button>
  </nav>}
 </section>
}
