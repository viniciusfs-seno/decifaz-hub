import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import {operationalFixture,checked} from './helpers/operational-fixture.mjs'
import {sql} from './helpers/local-db.mjs'
test.skip(process.env.HUB_REAL_E2E!=='1','Somente Supabase local')
test('Oportunidades: legado, negociações independentes, retomada, concorrência, auditoria e isolamento',async()=>{
 const f=await operationalFixture();try{
  const page=await checked(f.owner.client.rpc('hub_opportunities_page',{w:f.workspace}));expect(page.total).toBe(3);expect(page.rows.every(o=>o.legacy)).toBe(true)
  const create=body=>f.owner.client.rpc('hub_save_opportunity',{w:f.workspace,o:null,expected_revision:null,operation_id:randomUUID(),body:{company_id:f.lead,title:'Nova solução fictícia',...body}})
  let r=await checked(create({}));let op=r.current.opportunity;expect(op.status).toBe('active');expect(op.lead_id).toBe(f.lead);expect((await checked(f.owner.client.from('hub_leads').select('stage').eq('id',f.lead).single())).stage).toBe('Ganho')
  const save=(body,revision=op.revision,client=f.owner.client,id=randomUUID())=>client.rpc('hub_save_opportunity',{w:f.workspace,o:op.id,expected_revision:revision,operation_id:id,body})
  const id=randomUUID(),body={stage:'negotiation',status:'waiting',action:{title:'Próxima ação da negociação',owner_id:f.second.id,due:f.today}};r=await checked(save(body,op.revision,f.owner.client,id));op=r.current.opportunity;expect((await checked(save(body,0,f.owner.client,id))).current.opportunity.id).toBe(op.id);expect(r.current.activities).toHaveLength(1)
  const task=r.current.activities[0];expect(task.opportunity_id).toBe(op.id);expect((await checked(f.owner.client.from('hub_leads').select('stage,profile').eq('id',f.lead).single())).stage).toBe('Ganho')
  const simultaneous=await Promise.all([f.owner.client,f.second.client].map(c=>checked(save({title:'Edição concorrente'},op.revision,c))));expect(simultaneous.map(x=>x.status).sort()).toEqual(['conflict','saved']);op=(await checked(f.owner.client.rpc('hub_opportunity_detail',{w:f.workspace,o:op.id}))).opportunity
  expect((await save({status:'no_fit'})).error?.code).toBe('22023');op=(await checked(save({status:'no_fit',reason:'Motivo fictício'}))).current.opportunity;expect((await save({status:'active'})).error?.code).toBe('22023');op=(await checked(save({status:'active',retake:true,note:'Novo contexto fictício'}))).current.opportunity
  expect((await save({status:'won',stage:'closed'})).error?.code).toBe('42501')
  const before=op.revision;sql(`create function hub_private.fail_opportunity_test() returns trigger language plpgsql as $$begin raise exception 'Falha fictícia';end$$;create trigger fail_opportunity_test before insert on hub_opportunity_events for each row when(new.workspace_id='${f.workspace}'::uuid) execute function hub_private.fail_opportunity_test()`)
  try{expect((await save({title:'Não deve persistir'})).error).toBeTruthy()}finally{sql('drop trigger fail_opportunity_test on hub_opportunity_events;drop function hub_private.fail_opportunity_test()')};expect((await checked(f.owner.client.rpc('hub_opportunity_detail',{w:f.workspace,o:op.id}))).opportunity.revision).toBe(before)
  expect((await f.owner.client.rpc('hub_opportunity_detail',{w:f.other,o:op.id})).error?.code).toBe('42501');expect((await f.restricted.client.rpc('hub_opportunity_detail',{w:f.other,o:op.id})).error?.code).toBe('42501');expect((await f.restricted.client.from('hub_opportunities').update({status:'won'}).eq('id',op.id)).error?.code).toBe('42501')
  await checked(f.admin.from('hub_members').update({active:false}).eq('workspace_id',f.workspace).eq('user_id',f.restricted.id));expect((await f.restricted.client.rpc('hub_opportunities_page',{w:f.workspace})).error?.code).toBe('42501')
 }finally{await f.cleanup()}
})
test('Atividade de outra negociação não altera a empresa nem o acompanhamento legado',async()=>{
 const f=await operationalFixture();try{
  const r=await checked(f.owner.client.rpc('hub_save_opportunity',{w:f.workspace,o:null,expected_revision:null,operation_id:randomUUID(),body:{company_id:f.prospect,title:'Outro serviço',action:{title:'Contato independente',owner_id:f.owner.id,due:f.today}}})),op=r.current.opportunity,task=r.current.activities[0],company=await checked(f.owner.client.from('hub_leads').select('profile').eq('id',f.prospect).single())
  const completed=await checked(f.owner.client.rpc('hub_save_activity',{w:f.workspace,a:task.id,expected_revision:task.revision,operation_id:randomUUID(),body:{title:task.title,owner:task.owner,assigned_user_id:f.owner.id,due:task.due_on,status:'Concluída',result:'Resultado fictício',followup:{title:'Retorno independente',owner:task.owner,assigned_user_id:f.owner.id,due:f.today}}}));expect((await checked(f.owner.client.from('hub_activities').select('opportunity_id').eq('id',completed.followup_id).single())).opportunity_id).toBe(op.id);expect((await checked(f.owner.client.from('hub_leads').select('profile').eq('id',f.prospect).single())).profile).toEqual(company.profile)
  const detail=await checked(f.owner.client.rpc('hub_opportunity_detail',{w:f.workspace,o:op.id}));expect(detail.opportunity.primary_activity_id).toBe(completed.followup_id);expect(detail.activities).toHaveLength(2)
 }finally{await f.cleanup()}
})
