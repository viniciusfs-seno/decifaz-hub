import {test,expect} from '@playwright/test'
import {operationalFixture,checked} from './helpers/operational-fixture.mjs'
import {sql} from './helpers/local-db.mjs'
test.skip(process.env.HUB_REAL_E2E!=='1','Somente Supabase local')
test('Mesa comercial: cadastro curto, contexto, rascunho, diagnóstico, celular e temas',async({page})=>{
 const f=await operationalFixture();try{
  sql(`insert into hub_private.journey_settings values('${f.workspace}',true)`)
  await page.addInitScript(s=>localStorage.setItem('sb-127-auth-token',JSON.stringify(s)),f.owner.session);await page.goto('/')
  await page.getByRole('navigation').getByRole('button',{name:'Triagem comercial',exact:true}).click();await expect(page.getByRole('heading',{name:'Jornada comercial',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Nova oportunidade',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Cadastrar uma nova empresa').check();await dialog.getByLabel('Nome da empresa').fill('Jornada navegável · fictícia');await dialog.getByLabel('Nome da negociação').fill('Atendimento digital fictício');await dialog.getByRole('button',{name:'Criar oportunidade',exact:true}).click();await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading',{name:'Atendimento digital fictício',exact:true})).toBeVisible();await page.getByLabel('Observação relevante').fill('Rascunho mantido sem obrigação de registrar cada contato');await page.getByRole('tab',{name:'Diagnóstico e soluções',exact:true}).click();await page.getByRole('tab',{name:'Negociação',exact:true}).click();await expect(page.getByLabel('Observação relevante')).toHaveValue('Rascunho mantido sem obrigação de registrar cada contato')
  await page.getByRole('button',{name:'Salvar negociação',exact:true}).click();await expect(page.getByLabel('Observação relevante')).toHaveValue('')
  await page.getByRole('button',{name:'Salvar diagnóstico',exact:true}).click();await dialog.getByLabel('Resumo do diagnóstico').fill('Diagnóstico fictício sem score obrigatório');await dialog.getByRole('button',{name:'Salvar diagnóstico',exact:true}).click();await expect(dialog).toHaveCount(0)
  await page.getByRole('tab',{name:'Diagnóstico e soluções',exact:true}).click();await expect(page.getByText('Diagnóstico fictício sem score obrigatório',{exact:true})).toBeVisible()
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-results/jornada-mobile-claro.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.evaluate(()=>{document.documentElement.dataset.theme='dark';localStorage.setItem('decifaz-theme','dark')});await page.screenshot({path:'test-results/jornada-mobile-escuro.png',fullPage:true})
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'test-results/jornada-desktop-escuro.png',fullPage:true})
  await page.getByRole('button',{name:'Voltar às oportunidades',exact:true}).click();await expect(page.getByRole('heading',{name:'Jornada comercial',exact:true})).toBeVisible()
 }finally{await f.cleanup()}
})
