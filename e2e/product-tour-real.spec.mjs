import{test,expect}from'@playwright/test'
import{mkdirSync}from'node:fs'
import{operationalFixture,checked}from'./helpers/operational-fixture.mjs'
import{sql,literal,session,authenticate}from'./helpers/local-db.mjs'

test.describe.configure({mode:'serial'})
test.use({trace:'off',video:'off'})
const version='portal-intro-v1'
async function fixture(){
 const f=await operationalFixture()
 // Tour fixture only: profile validation/photos have their own real Auth suite.
 for(const user of[f.owner,f.second,f.restricted])sql(`insert into hub_private.account_profiles(user_id,full_name,phone,work_uf,work_city,work_area,avatar_path) values(${literal(user.id)},'Integrante Fictício','+5585999990000','CE','Fortaleza','Área fictícia',${literal(user.id+'/ficticia.jpg')})`)
 return f
}
async function enter(page,user){
 await page.goto('/')
 await page.getByLabel('E-mail',{exact:true}).fill(user.email)
 await page.getByLabel('Senha',{exact:true}).fill(user.password)
 await page.getByRole('button',{name:'Entrar',exact:true}).click()
}
const tour=page=>page.getByRole('dialog',{name:'Conheça o portal',exact:true})
async function advance(page,count){for(let i=0;i<count;i++)await tour(page).getByRole('button',{name:'Próximo',exact:true}).click()}
async function expectSpotlight(page,anchor){
 const spotlight=page.locator('.product-tour-cutout')
 await expect(spotlight).toBeVisible()
 await expect.poll(()=>page.evaluate(anchor=>{
  const target=document.querySelector(`[data-tour-anchor="${anchor}"]`).getBoundingClientRect()
  const cutout=document.querySelector('.product-tour-cutout').getBoundingClientRect()
  const panel=document.querySelector('dialog[open]').getBoundingClientRect()
  const revealsTarget=cutout.left<=target.left&&cutout.right>=target.right&&cutout.top<=target.top&&cutout.bottom>=target.bottom
  const noOverlap=panel.right<=cutout.left||panel.left>=cutout.right||panel.bottom<=cutout.top||panel.top>=cutout.bottom
  return revealsTarget&&noOverlap
 },anchor)).toBe(true)
}

test('Estado próprio, autorização, vínculo ativo e escrita direta bloqueada',async()=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Somente banco local')
 const f=await fixture()
 try{
  expect(await checked(f.owner.client.rpc('hub_product_tour',{version}))).toEqual({version,status:'unseen'})
  expect(await checked(f.owner.client.rpc('hub_set_product_tour',{version,outcome:'skipped'}))).toEqual({version,status:'skipped'})
  expect((await checked(f.second.client.rpc('hub_product_tour',{version}))).status).toBe('unseen')
  expect((await f.owner.client.rpc('hub_set_product_tour',{version:'other',outcome:'completed'})).error?.code).toBe('22023')
  expect((await f.owner.client.rpc('hub_set_product_tour',{version,outcome:'unknown'})).error?.code).toBe('22023')
  expect(sql("select has_table_privilege('authenticated','hub_private.product_tours','select,insert,update,delete') or has_function_privilege('anon','public.hub_product_tour(text)','execute')")).toBe('f')
  sql(`update public.hub_members set active=false where user_id=${literal(f.owner.id)}`)
  expect((await f.owner.client.rpc('hub_product_tour',{version})).error?.code).toBe('42501')
  expect((await f.owner.client.rpc('hub_set_product_tour',{version,outcome:'completed'})).error?.code).toBe('42501')
  sql(`delete from hub_private.account_profiles where user_id=${literal(f.second.id)}`)
  expect((await f.second.client.rpc('hub_product_tour',{version})).error?.code).toBe('42501')
 }finally{await f.cleanup()}
})

test('Duas sessões concorrentes: conclusão prevalece e repetição não duplica estado',async()=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Somente banco local')
 const f=await fixture(),a=session(),b=session()
 try{
  const claim=`select set_config('request.jwt.claims','{"amr":[{"method":"password"}]}',true);`
  a.child.stdin.write(`begin;${authenticate(f.owner.id)}${claim}select public.hub_set_product_tour('${version}','completed');\n`)
  await expect.poll(()=>a.output()).toContain('completed')
  b.child.stdin.end(`set application_name='hub-tour-concurrent-b';begin;${authenticate(f.owner.id)}${claim}select public.hub_set_product_tour('${version}','skipped');commit;\n`)
  await expect.poll(()=>sql("select count(*) from pg_stat_activity where application_name='hub-tour-concurrent-b' and wait_event_type='Lock'")).toBe('1')
  a.child.stdin.end('commit;\n');await Promise.all([a.done,b.done])
  expect((await checked(f.owner.client.rpc('hub_product_tour',{version}))).status).toBe('completed')
  await checked(f.owner.client.rpc('hub_set_product_tour',{version,outcome:'completed'}))
  expect(sql(`select count(*) from hub_private.product_tours where user_id=${literal(f.owner.id)}`)).toBe('1')
 }finally{a.child.kill();b.child.kill();await f.cleanup()}
})

test('Primeiro acesso, pular, outro dispositivo, replay, teclado e guia',async({page,browser})=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Somente banco local')
 const f=await fixture(),second=await browser.newContext()
 mkdirSync('.validation/tour-captures',{recursive:true})
 try{
  // Already validated by AccountAccess/RPCs: an additional browser user lookup
  // must not be required for the first tour or the Help entry to appear.
  await page.route('**/auth/v1/user',route=>route.abort())
  await page.setViewportSize({width:1440,height:1000});await enter(page,f.owner)
  await expect(tour(page)).toBeVisible();await expect(tour(page).getByText('Passo 1 de 8',{exact:true})).toBeVisible()
  await expectSpotlight(page,'dashboard')
  await advance(page,1)
  await expectSpotlight(page,'header')
  await expect(tour(page).locator('figure')).toContainText('Cabeçalho → Buscar')
  await page.screenshot({path:'.validation/tour-captures/desktop-claro.png'})
  await page.keyboard.press('Escape');await expect(tour(page)).toHaveCount(0)
  await expect.poll(async()=> (await checked(f.owner.client.rpc('hub_product_tour',{version}))).status).toBe('skipped')
  const other=await second.newPage();await enter(other,f.owner)
  await expect(other.getByRole('heading',{name:'Fila de ações',exact:true})).toBeVisible();await other.waitForTimeout(1300);await expect(tour(other)).toHaveCount(0)
  await page.getByRole('button',{name:'Ativar tema escuro'}).click()
  await page.getByRole('button',{name:'Conhecer o portal',exact:true}).click();await expectSpotlight(page,'dashboard');await page.screenshot({path:'.validation/tour-captures/desktop-escuro.png'})
  for(const anchor of ['header','triagem','projetos','contratos','vencimentos']){await advance(page,1);await expectSpotlight(page,anchor)}
  await expect(tour(page).getByRole('heading',{name:'Separe o previsto do que foi pago'})).toBeVisible()
  await page.keyboard.press('Tab');expect(await page.evaluate(()=>!!document.activeElement?.closest('dialog'))).toBe(true)
  for(const anchor of ['equipe','ajuda']){await advance(page,1);await expectSpotlight(page,anchor)}
  await tour(page).getByRole('button',{name:'Concluir e abrir o guia de início'}).click()
  await expect(page.getByRole('heading',{name:'Base de conhecimento',exact:true})).toBeVisible()
  await expect(page.locator('.article h2')).toHaveText('Início diário dos sócios')
  await expect.poll(async()=> (await checked(f.owner.client.rpc('hub_product_tour',{version}))).status).toBe('completed')
  await page.getByRole('button',{name:'Conhecer o portal',exact:true}).click();await page.keyboard.press('Escape')
  await expect(page.getByRole('button',{name:'Conhecer o portal',exact:true})).toBeFocused()
  expect((await checked(f.owner.client.rpc('hub_product_tour',{version}))).status).toBe('completed')
 }finally{await second.close();await f.cleanup()}
})

test('Comercial no celular, temas, zoom, falha de gravação e recuperação sem bloquear',async({page})=>{
 test.setTimeout(60000)
 test.skip(process.env.HUB_REAL_E2E!=='1','Somente banco local')
 const f=await fixture();mkdirSync('.validation/tour-captures',{recursive:true})
 try{
  await page.setViewportSize({width:390,height:844});await enter(page,f.restricted)
  await expect(tour(page)).toBeVisible();await expect(tour(page).getByText('Passo 1 de 6',{exact:true})).toBeVisible()
  await expectSpotlight(page,'dashboard')
  await advance(page,1)
  await expectSpotlight(page,'header')
  await tour(page).getByRole('button',{name:'Anterior'}).click()
  await expectSpotlight(page,'dashboard')
  await page.screenshot({path:'.validation/tour-captures/mobile-claro.png'})
  await page.route('**/rest/v1/rpc/hub_set_product_tour',route=>route.fulfill({status:503,contentType:'application/json',body:'{"message":"Falha fictícia"}'}))
  await tour(page).getByRole('button',{name:'Pular tour'}).click();await expect(page.getByRole('status').filter({hasText:'Não foi possível sincronizar'})).toBeVisible()
  await page.getByRole('button',{name:'Dispensar mensagem'}).click();await page.getByRole('button',{name:'Ativar tema escuro'}).click()
  await page.getByRole('button',{name:'Abrir navegação'}).click();await page.getByRole('button',{name:'Conhecer o portal',exact:true}).click()
  await expect(tour(page)).toBeVisible();await advance(page,5);await expect(tour(page).getByRole('heading',{name:'Retome estas orientações quando precisar'})).toBeVisible()
  await expectSpotlight(page,'ajuda')
  await page.screenshot({path:'.validation/tour-captures/mobile-escuro.png'})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  await test.step('Escape devolve foco à Ajuda e mantém o menu móvel até fechamento explícito',async()=>{
   await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Conhecer o portal',exact:true})).toBeFocused()
   await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Abrir navegação',exact:true})).toBeFocused()
  })
  await page.unroute('**/rest/v1/rpc/hub_set_product_tour');await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect.poll(async()=> (await checked(f.restricted.client.rpc('hub_product_tour',{version}))).status).toBe('skipped')
  await page.setViewportSize({width:720,height:500});await page.getByRole('button',{name:'Ativar tema claro'}).click();await page.getByRole('button',{name:'Abrir navegação'}).click();await page.getByRole('button',{name:'Conhecer o portal',exact:true}).click()
  await expect(tour(page).getByRole('button',{name:'Próximo',exact:true})).toBeInViewport()
  await page.keyboard.press('Escape')
 }finally{await f.cleanup()}
})

test('Desativação fecha o tour aberto sem expor outro espaço ou transportar rascunho',async({page})=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Somente banco local')
 const f=await fixture()
 try{
  await enter(page,f.owner);await expect(tour(page)).toBeVisible()
  sql(`update public.hub_members set active=false where user_id=${literal(f.owner.id)}`)
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await expect(tour(page)).toHaveCount(0,{timeout:20000})
  await expect(page.getByRole('button',{name:'Conhecer o portal',exact:true})).toHaveCount(0)
  expect((await f.owner.client.rpc('hub_set_product_tour',{version,outcome:'completed'})).error?.code).toBe('42501')
 }finally{await f.cleanup()}
})
