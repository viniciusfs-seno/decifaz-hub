import {test,expect} from '@playwright/test'
import {randomUUID as uuid} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {operationalFixture,checked} from './helpers/operational-fixture.mjs'

test('Dashboard: mapa agrupa locais próximos, troca a visão, aproxima, abre o projeto e explica os que ficaram fora',async({page})=>{
 test.skip(process.env.HUB_REAL_E2E!=='1','Requer pilha local.')
 test.setTimeout(90000)
 const f=await operationalFixture()
 try{
  const extra=[
   ['Oficina Caucaia · fictícia','Caucaia',{uf:'CE',municipality_id:'2303709'},'Agenda · Caucaia'],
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
  await expect(map.getByText('4 locais · 4 projetos',{exact:true})).toBeVisible()
  await expect(map.getByRole('button',{name:'Rosario · Santa Fe · Argentina: 1 projeto'})).toBeVisible()
  expect(georef.map(url=>Object.fromEntries(url.searchParams))).toEqual([{nombre:'Rosario',provincia:'Santa Fe',max:'1',campos:'centroide'}])
  await map.getByText('1 projeto sem posição no mapa',{exact:true}).click()
  await expect(map.getByText('Mapa ainda sem coordenadas para Portugal',{exact:true})).toBeVisible()
  // Fortaleza and Caucaia are 30 km apart: one group pin until the map zooms in.
  const group=map.getByRole('button',{name:/^2 locais próximos (.*Fortaleza · CE.*): 2 projetos$/})
  await expect(group).toBeVisible()
  await expect(map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'})).toHaveCount(0)
  await group.press('Enter')
  await expect(map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'})).toBeVisible()
  await expect(map.getByRole('button',{name:'Caucaia · CE: 1 projeto'})).toBeVisible()
  await map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'}).press('Enter')
  await expect(map.getByRole('button',{name:'Pedidos digitais · Horizonte',exact:true})).toBeVisible()
  await map.getByRole('button',{name:'Voltar ao enquadramento da visão'}).click()
  await expect(group).toBeVisible()
  const modes=map.getByRole('group',{name:'Visão do mapa'})
  await expect(modes.getByRole('button')).toHaveText(['Todos os locais','Mundo','Brasil (3)','Argentina (1)'])
  await modes.getByRole('button',{name:'Argentina (1)'}).click()
  await expect(modes.getByRole('button',{name:'Argentina (1)'})).toHaveAttribute('aria-pressed','true')
  await expect(map.getByRole('button',{name:'Rosario · Santa Fe · Argentina: 1 projeto'})).toBeInViewport()
  await modes.getByRole('button',{name:'Mundo'}).click()
  await map.getByRole('button',{name:'Aproximar'}).click()
  await map.getByRole('button',{name:'Afastar'}).click()
  await modes.getByRole('button',{name:'Todos os locais'}).click()
  await group.press('Enter')
  await map.getByRole('button',{name:'Fortaleza · CE: 1 projeto'}).press('Enter')
  await mkdir('.validation/projects-map',{recursive:true})
  for(const [width,theme] of [[1440,'light'],[390,'dark']]){
   await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme)
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
   await map.screenshot({path:`.validation/projects-map/mapa-${width}-${theme}.png`})
  }
  await page.setViewportSize({width:1440,height:900})
  await map.getByRole('group',{name:'Visão do mapa'}).getByRole('button',{name:'Mundo'}).click()
  await map.locator('.projects-map-canvas').screenshot({path:'.validation/projects-map/mapa-mundo.png'})
  await map.getByRole('group',{name:'Visão do mapa'}).getByRole('button',{name:'Argentina (1)'}).click()
  await map.locator('.projects-map-canvas').screenshot({path:'.validation/projects-map/mapa-argentina.png'})
  await map.getByRole('button',{name:'Rosario · Santa Fe · Argentina',exact:true}).click()
  await map.getByRole('button',{name:'Fortaleza · CE',exact:true}).click()
  await map.getByRole('button',{name:'Pedidos digitais · Horizonte',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Pedidos digitais · Horizonte'}).first()).toBeVisible()
 }finally{await f.cleanup()}
})
