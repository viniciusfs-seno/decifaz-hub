import {useEffect,useState} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {useViewState} from './view-state'
import {opportunityStages} from './opportunity-data'
export function OpportunityDashboard({client,workspace,revision,open}:{client:SupabaseClient;workspace:string;revision:number;open:()=>void}){
 const [data,setData]=useState<{opportunities:number;active:number;legacy:number;stages:Record<string,number>}>(),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 const [,setView]=useViewState('opportunity-desk',{q:'',stage:'',status:'',owner:'',skip:0,selected:'',kanban:false})
 useEffect(()=>{let live=true;setError(false);void client.rpc('hub_opportunity_overview',{w:workspace}).then(r=>{if(!live)return;if(r.error){setError(true);return}setData(r.data)});return()=>{live=false}},[client,workspace,revision,retry])
 const show=(stage='')=>{setView({q:'',stage,status:'',owner:'',skip:0,selected:'',kanban:true});open()}
 return <section className="panel" aria-label="Funil por oportunidade"><h2>Funil por oportunidade</h2>{error?<p role="alert">Não foi possível consultar. <button className="button" onClick={()=>setRetry(n=>n+1)}>Tentar funil novamente</button></p>:!data?<p role="status">Consultando negociações…</p>:<><p>{data.opportunities} negociações · {data.active} em andamento, aguardando ou pausadas · {data.legacy} legadas. Etapas pertencem às negociações; o cadastro da empresa é compartilhado.</p><div className="op-funnel">{Object.entries(opportunityStages).filter(([id])=>data.stages?.[id]).map(([id,label])=><button key={id} onClick={()=>show(id)}><span>{label}<b>{data.stages[id]}</b></span></button>)}</div><button className="button" onClick={()=>show()}>Abrir todas as oportunidades</button></>}</section>
}
