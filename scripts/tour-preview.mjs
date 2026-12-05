import{chromium,expect}from'@playwright/test'
import fs from'node:fs'
const origin=process.env.HUB_HML_PREVIEW_URL,password=process.env.HUB_HML_REVIEW_PASSWORD,sha=process.env.HUB_HML_EXPECTED_SHA
if(!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin??'')||!password||!sha)throw Error('Prévia fictícia protegida obrigatória')
const browser=await chromium.launch();fs.mkdirSync('.validation/tour-external',{recursive:true})
try{
 for(const[persona,width,theme,total]of[['admin',1440,'light',8],['admin',390,'dark',8],['comercial',390,'light',6]]){
  const context=await browser.newContext({locale:'pt-BR',viewport:{width,height:900},timezoneId:'America/Fortaleza'}),page=await context.newPage()
  try{
   await page.addInitScript(t=>localStorage.setItem('decifaz-theme',t),theme)
   expect((await context.request.get(origin+'/__supabase/rest/v1/hub_leads')).status()).toBe(401)
   await page.goto(origin);await page.getByLabel('Senha de revisão').fill(password);await page.getByRole('button',{name:'Entrar na homologação',exact:true}).click()
   const health=await(await context.request.get(origin+'/__health')).json();if(health.candidate!==sha||!health.isolated)throw Error('SHA ou isolamento divergente')
   await page.goto(origin+'/__review/persona/'+persona)
   await expect(page.getByRole('heading',{name:'Fila de ações',exact:true})).toBeVisible()
   const dialog=page.getByRole('dialog',{name:'Conheça o portal',exact:true})
   await dialog.waitFor({state:'visible',timeout:1800}).catch(()=>{})
   // Replays deliberately exercise the once-per-person state across contexts.
   if(!await dialog.isVisible()){
    const menu=page.getByRole('button',{name:'Abrir navegação',exact:true});if(await menu.isVisible())await menu.click()
    await page.getByRole('button',{name:'Conhecer o portal',exact:true}).click()
   }
   await expect(dialog).toBeVisible();await expect(dialog.getByText('Passo 1 de '+total,{exact:true})).toBeVisible()
   await page.screenshot({path:`.validation/tour-external/${persona}-${width}-${theme}.png`})
   for(let i=1;i<total;i++)await dialog.getByRole('button',{name:'Próximo',exact:true}).click()
   await expect(dialog.getByRole('heading',{name:'Retome estas orientações quando precisar'})).toBeVisible()
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
   await dialog.getByRole('button',{name:'Pular tour',exact:true}).click();await expect(dialog).toHaveCount(0)
  }finally{await context.close()}
 }
 fs.writeFileSync('.validation/tour-external/result.json',JSON.stringify({sha,externalRunner:true,isolated:true,protectedApi:true,admin:true,commercial:true,mobileEmulated:true,dark:true,passed:true}))
 console.log('Tour conferido por navegador externo; prévia protegida e somente dados fictícios.')
}finally{await browser.close()}
