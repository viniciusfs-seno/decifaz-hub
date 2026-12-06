import {test,expect} from '@playwright/test'
import {randomUUID as uuid} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {operationalFixture,checked} from './helpers/operational-fixture.mjs'

test('Dashboard: mapa agrupa projetos por cidade, abre o projeto e explica os que ficaram fora',async({page})=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Requer pilha local.')
 test.setTimeout(90000)
 const f=await operationalFixture()
 try{
  const extra=[
   ['Padaria Paulista · fictícia','São Paulo',{uf:'SP',municipality_id:'3550308'},'Pedidos · Paulista'],
   ['Estudio Rosario · ficticio','Rosario',{country:'AR',address_region:'Santa Fe'},'Agenda · Rosario'],
   ['Loja Lisboa · fictícia','Lisboa',{country:'PT',address_region:'Lisboa'},'Catálogo · Lisboa'],
  ]
  for(const [name,city,profile,title] of extra){
   const lead=uuid(),proposal=uuid(),body={title,scope:'Escopo fictício',services:['Cardápio digital'],setup:1000,monthly:100,terms:'Condição fictícia',validity:f.today,events:[],version:1}
   await checked(f.admin.from('hub_leads').insert({workspace_id:f.workspace,id:lead,name,segment:'Serviços',city,stage:'Ganho',profile:{owner:'Marina · fictícia',...profile}}))
   await checked(f.admin.from('hub_proposals').insert({workspace_id:f.workspace,id:proposal,lead_id:lead,series_id:proposal,version:1,status:'Aceita',record:body}))
   await checked(f.admin.from('hub_projects').insert({workspace_id:f.workspace,proposal_id:proposal,lead_id:lead,approved:body,owner:'Marina · fictícia',due_on:f.today,status:'Em homologação',deliverables:'Entrega fictícia'}))
  }
  const georef=[]
  await page.route('https://apis.datos.gob.ar/georef/**',route=>{georef.push(new URL(route.request().url()));return route.fulfill({json:{localidades:[{centroide:{lat:-32.95,lon:-60.64}}]}})})
  await page.addInitScript(s=>localStorage.setItem('sb-127-auth-token',JSON.stringify(s)),f.owner.session);await page.goto('/')
  const map=page.getByRole('region',{name:'Onde a Decifaz está'})
  await expect(map.getByText('3 locais · 3 projetos',{exact:true})).toBeVisible()
  await expect(map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'})).toBeVisible()
  await expect(map.getByRole('button',{name:'Rosario · Santa Fe · Argentina: 1 projeto'})).toBeVisible()
  expect(georef.map(url=>Object.fromEntries(url.searchParams))).toEqual([{nombre:'Rosario',provincia:'Santa Fe',max:'1',campos:'centroide'}])
  await map.getByText('1 projeto sem posição no mapa',{exact:true}).click()
  await expect(map.getByText('Mapa ainda sem coordenadas para Portugal',{exact:true})).toBeVisible()
  await map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'}).press('Enter')
  await expect(map.getByRole('button',{name:'Pedidos digitais · Horizonte',exact:true})).toBeVisible()
  await mkdir('.validation/projects-map',{recursive:true})
  for(const [width,theme] of [[1440,'light'],[390,'dark']]){
   await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme)
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
   await map.screenshot({path:`.validation/projects-map/mapa-${width}-${theme}.png`})
  }
  await map.getByRole('button',{name:'Pedidos digitais · Horizonte',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Pedidos digitais · Horizonte'}).first()).toBeVisible()
 }finally{await f.cleanup()}
})
