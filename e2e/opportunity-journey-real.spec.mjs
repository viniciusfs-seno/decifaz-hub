import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import {operationalFixture,checked} from './helpers/operational-fixture.mjs'
import {sql} from './helpers/local-db.mjs'
test.skip(process.env.HUB_REAL_E2E!=='1','Somente Supabase local')
test('Jornada: diagnóstico sem score, reunião única com ata e acompanhamento, proposta e aceite reservado',async()=>{
 const f=await operationalFixture();try{
  let op=(await checked(f.owner.client.rpc('hub_save_opportunity',{w:f.workspace,o:null,expected_revision:null,operation_id:randomUUID(),body:{company_id:f.prospect,title:'Jornada fictícia'}}))).current.opportunity
  const command=async(command,body,client=f.owner.client)=>{const r=await checked(client.rpc('hub_opportunity_command',{w:f.workspace,o:op.id,expected_revision:op.revision,operation_id:randomUUID(),command,body}));expect(r.status).toBe('saved');op=r.current.opportunity;return r}
  await command('diagnosis',{record:{summary:'Necessidade relatada fictícia',needs:'Organizar atendimento'},scores:[null,null,null,null,null,null,null],completed:false},f.restricted.client)
  expect((await checked(f.owner.client.rpc('hub_opportunity_detail',{w:f.workspace,o:op.id}))).diagnosis.completed).toBe(false)
  const meeting=randomUUID(),record={participants:'Participante fictício',owner:'Admin fictício',owner_id:f.owner.id,agenda:'Atendimento',answers:{},checked:[],summary:'',tools:'',objections:'',budget:'',next:'',due:''}
  await command('meeting',{id:meeting,date:f.today,time:'10:00',state:'Agendada',record})
  let m=await checked(f.owner.client.from('hub_meetings').select('id,revision,opportunity_id,starts_at').eq('id',meeting).single());expect(m.opportunity_id).toBe(op.id);expect(m.starts_at).toContain('13:00')
  expect((await checked(f.owner.client.rpc('hub_opportunity_history',{w:f.workspace,o:op.id}))).filter(e=>e.kind==='meeting')).toHaveLength(1)
  await command('meeting',{id:meeting,revision:m.revision,date:f.today,state:'Realizada',record:{...record,summary:'Diagnóstico fictício realizado'},followup:{title:'Enviar proposta fictícia',owner_id:f.owner.id,due:f.today}})
  expect((await checked(f.owner.client.rpc('hub_opportunity_detail',{w:f.workspace,o:op.id}))).activities).toHaveLength(1)
  const proposal=randomUUID(),base={id:proposal,series_id:proposal,version:1,meeting_id:meeting,record:{title:'Solução fictícia',scope:'Escopo inicial',services:[],setup:2400,monthly:180,terms:'Condição reservada fictícia',validity:f.today}}
  await command('proposal',base)
  const {setup,monthly,terms,...commercialScope}=base.record
  await command('proposal',{...base,record:{...commercialScope,scope:'Escopo comercial'}},f.restricted.client)
  const commercial=await checked(f.restricted.client.from('hub_proposals_visible').select('*').eq('id',proposal).single());expect(commercial.opportunity_id).toBe(op.id);expect(JSON.stringify(commercial)).not.toContain('2400');expect(JSON.stringify(commercial)).not.toContain('Condição reservada')
  const admin=await checked(f.owner.client.from('hub_proposals_visible').select('*').eq('id',proposal).single());expect(admin.record.setup).toBe(2400)
  await command('proposal',{...base,record:null,decision:'Enviada',occurred:f.today,evidence:'Envio manual fictício',channel:'Reunião'})
  expect(op.stage).toBe('proposal_sent')
  const denied=await f.restricted.client.rpc('hub_opportunity_command',{w:f.workspace,o:op.id,expected_revision:op.revision,operation_id:randomUUID(),command:'proposal',body:{...base,record:null,decision:'Aceita',occurred:f.today,evidence:'Sem autorização'}});expect(denied.error).toBeTruthy()
  await command('proposal',{...base,record:null,decision:'Aceita',occurred:f.today,evidence:'Aceite administrativo fictício'})
  expect(op.stage).toBe('contracting');expect(op.status).toBe('active');expect((await checked(f.owner.client.from('hub_leads').select('stage').eq('id',f.prospect).single())).stage).toBe('Qualificado')
 }finally{await f.cleanup()}
})

test('Nova empresa adota uma oportunidade e aviso não depende do ganho de outra negociação',async()=>{
 const f=await operationalFixture();try{
  const created=await checked(f.owner.client.rpc('hub_save_opportunity',{w:f.workspace,o:null,expected_revision:null,operation_id:randomUUID(),body:{company:{name:'Empresa nova fictícia'},title:'Primeiro ciclo'}}));expect(created.current.opportunity.legacy).toBe(false)
  const rows=await checked(f.owner.client.from('hub_opportunities').select('id').eq('lead_id',created.current.company.id));expect(rows).toHaveLength(1)
  await checked(f.owner.client.rpc('hub_save_opportunity',{w:f.workspace,o:null,expected_revision:null,operation_id:randomUUID(),body:{company_id:f.lead,title:'Outro serviço ativo',action:{title:'Acompanhar nova solução',owner_id:f.owner.id,due:f.today}}}))
  const overview=await checked(f.owner.client.rpc('hub_opportunity_overview',{w:f.workspace}));expect(overview.pending).toBeGreaterThan(0)
  expect(Number(sql(`select count(*) from hub_private.commercial_due_sources('${f.workspace}') where title='Acompanhar nova solução' and pending`))).toBe(1)
 }finally{await f.cleanup()}
})
