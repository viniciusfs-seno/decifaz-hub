import{test,expect}from'@playwright/test'
import{mkdirSync}from'node:fs'
import{authEmail}from'../supabase/functions/_shared/brand-email.mjs'

test('E-mails Decifaz: textos diretos, ação identificada e leitura em desktop/celular',async({page})=>{
 mkdirSync('.validation/account-captures',{recursive:true})
 for(const kind of ['invite','recovery','password_changed'])for(const width of [390,1440]){
  await page.setViewportSize({width,height:900})
  await page.setContent(authEmail(kind,{siteUrl:'https://hub.example.invalid/',tokenHash:'exemplo-sem-credencial'}).html)
  await expect(page.getByRole('heading',{level:1})).toBeVisible()
  await expect(page.getByRole('link')).toHaveCount(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
  await page.screenshot({path:'.validation/account-captures/email-'+kind+'-'+width+'.png',fullPage:true})
 }
})
