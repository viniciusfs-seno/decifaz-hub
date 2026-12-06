import {createPortal,flushSync} from 'react-dom'
import {useEffect,useState,type ReactNode} from 'react'
import {displayBusinessLocation} from './address-lookup'
import {verificationChecks,verificationOptions} from './commercial-classifications'
import {clientKinds,clientTerms,legalForms} from './client-profile'
import {MarkdownText} from './markdown-text'
import type {PilotLead} from './pilot-journey'

// Print-only ficha: filled fields and full texts, no controls. It sits directly under <body> so the
// print stylesheet can hide the app and keep only this section. It exists only while printing
// (button or Ctrl+P), so the page never carries a hidden duplicate of the ficha.
export function LeadPrint({lead}:{lead:PilotLead}){
 const [printedAt,setPrintedAt]=useState('')
 useEffect(()=>{const start=()=>flushSync(()=>setPrintedAt(new Date().toLocaleString('pt-BR'))),end=()=>setPrintedAt('');addEventListener('beforeprint',start);addEventListener('afterprint',end);return()=>{removeEventListener('beforeprint',start);removeEventListener('afterprint',end)}},[])
 if(!printedAt)return null
 const p=lead.profile as Record<string,unknown>,s=(k:string)=>typeof p[k]==='string'?(p[k] as string).trim():''
 const label=(list:readonly (readonly [string,string])[],k:string)=>list.find(([id])=>id===s(k))?.[1]??''
 const terms=clientTerms(p.client_kind),services=Array.isArray(p.services)?p.services as string[]:[]
 const criteria=s('verification_criteria').split(',').map(k=>verificationChecks.find(([id])=>id===k)?.[1]).filter(Boolean).join(' · ')
 const section=(title:string,rows:[string,ReactNode][])=>{const filled=rows.filter(([,v])=>v);return filled.length?<section><h2>{title}</h2><dl>{filled.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>:null}
 const md=(k:string)=>s(k)&&<MarkdownText text={s(k)}/>
 return createPortal(<article className="lead-print">
  <h1>{lead.name}</h1>
  <p>{[label(clientKinds,'client_kind'),lead.segment,lead.stage].filter(Boolean).join(' · ')}</p>
  {section('Identificação e formalização',[['Formalização',label(legalForms,'legal_form')],['CNPJ',s('legal_form')==='pj'&&s('cnpj')],['Razão social',s('legal_form')==='pj'&&s('legal_name')],['Registro profissional',s('professional_registry')]])}
  {section('Localização',[['Localização',displayBusinessLocation(lead.city,p)],['Área de atuação',s('site_type')==='none'&&s('service_area')],['Região (texto antigo)',s('region')],['Endereço (texto antigo)',s('address')]])}
  {section('Canais e contato',[[terms.contact,s('contact')],['Contato do responsável',s('contact_same')==='true'?'Mesmo contato do estabelecimento':s('contactInfo')],['WhatsApp',s('whatsapp')],['Instagram',s('instagram')],['Site',s('website')],['Outros canais',s('other')]])}
  {section('Contexto comercial',[['Origem',[s('origin'),s('origin_other')].filter(Boolean).join(' · ')],['Verificação',label(verificationOptions,'verification_code')||s('verification')],['Critérios conferidos',criteria],['Evidências da verificação',md('verification_note')],['Necessidades identificadas',md('needs')]])}
  {section('Encaminhamento',[['Responsável Decifaz',s('owner')],['Próxima ação',s('next')],['Detalhes da próxima ação',md('next_details')],['Prazo',s('due')&&new Date(s('due')+'T12:00:00').toLocaleDateString('pt-BR')],['Motivo para ausência de prazo',!s('due')&&s('noDueReason')]])}
  {section('Soluções e observações',[['Soluções aplicáveis',services.length>0&&<ul>{services.map(x=><li key={x}>{x}</li>)}</ul>],['Observações e evidências',lead.notes.trim()&&<MarkdownText text={lead.notes}/>]])}
  <footer>Ficha impressa em {printedAt}</footer>
 </article>,document.body)
}
