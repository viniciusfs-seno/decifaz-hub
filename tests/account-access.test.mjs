import test from'node:test'
import assert from'node:assert/strict'
import{parseAccountReturn,authRedirect,accountExpansionMissing}from'../src/account-return.ts'
import{authEmail,brandEmail}from'../supabase/functions/_shared/brand-email.mjs'
import{inviteMailConfig,deliverInvite}from'../supabase/functions/_shared/auth-invite.mjs'

test('Retorno Auth remove credenciais da URL e conserva somente o convite',()=>{
 const token='a'.repeat(64),id='00000000-0000-4000-8000-000000000001',r=parseAccountReturn('https://hub.example.invalid/#auth=invite&type=invite&token_hash='+token+'&convite='+id)
 assert.equal(r.result.type,'invite');assert.equal(r.result.tokenHash,token);assert.equal(new URL(r.clean).searchParams.get('convite'),id);assert.equal(new URL(r.clean).hash,'');assert.ok(!r.clean.includes(token))
 const legacy=parseAccountReturn('https://hub.example.invalid/#access_token=private&refresh_token=private&type=magiclink')
 assert.deepEqual(legacy.result,{invalid:true});assert.equal(new URL(legacy.clean).hash,'')
})
test('Redirecionamento usa somente origem segura, sem credenciais ou caminhos arbitrários',()=>{
 assert.equal(authRedirect('https://hub.example.invalid/path?next=outside'),'https://hub.example.invalid/')
 assert.throws(()=>authRedirect('https://private@example.invalid/'));assert.throws(()=>authRedirect('http://outside.example.invalid/'))
 assert.equal(authRedirect('http://127.0.0.1:4181/'),'http://127.0.0.1:4181/')
})

test('Compatibilidade pré-expansão aceita somente ausência específica da RPC, nunca recusa ou rede',()=>{
 assert.equal(accountExpansionMissing({code:'PGRST202',message:'Could not find public.hub_account_status in schema cache'}),true)
 for(const error of [null,{code:'42501',message:'hub_account_status'},{code:'PGRST202',message:'another_function'},{message:'network failed'}])assert.equal(accountExpansionMissing(error),false)
})
test('Emails usam identidade, texto português e credenciais somente em fragmento',()=>{
 const mail=authEmail('recovery',{siteUrl:'https://hub.example.invalid/',tokenHash:'ficticio'})
 assert.ok(mail.html.includes('#3a4a6f'));assert.ok(mail.html.includes('#ff6a13'));assert.ok(mail.html.includes('Defina sua senha'));assert.ok(mail.text.includes('/#auth=recovery'))
 const normal=authEmail('magic_link',{siteUrl:'https://hub.example.invalid/'})
 assert.ok(!normal.html.includes('TokenHash'));assert.ok(!normal.html.includes('ConfirmationURL'))
 const escaped=brandEmail({title:'<script>invalido</script>',intro:'A & B',actionLabel:'Abrir',actionUrl:'https://hub.example.invalid/'})
 assert.ok(!escaped.includes('<script>'));assert.ok(escaped.includes('A &amp; B'))
})
test('Mailer de convite começa desligado e sandbox recusa destinos e remetentes reais',()=>{
 assert.deepEqual(inviteMailConfig({}),{mode:'off'})
 assert.throws(()=>inviteMailConfig({HUB_AUTH_MAIL_MODE:'mailpit',SUPABASE_URL:'https://remote.example.invalid',HUB_AUTH_PORTAL_URL:'http://127.0.0.1:4181/'}))
 assert.throws(()=>inviteMailConfig({HUB_AUTH_MAIL_MODE:'resend'}))
 const c=inviteMailConfig({HUB_AUTH_MAIL_MODE:'mailpit',SUPABASE_URL:'http://127.0.0.1:54321',HUB_AUTH_PORTAL_URL:'http://127.0.0.1:4181/'})
 assert.equal(c.mode,'mailpit')
})
test('Convite sem autorização não gera credencial nem chama o provedor',async()=>{
 let called=false
 const result=await deliverInvite({inviteId:'00000000-0000-4000-8000-000000000001',config:{mode:'mailpit'},admin:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{workspace_id:'fake'}})})})}),auth:{admin:{generateLink:async()=>{called=true}}}},caller:{rpc:async()=>({error:{code:'42501'}})},fetcher:async()=>{called=true}})
 assert.equal(result.state,'rejected');assert.equal(called,false)
})

test('Conta não confirmada recebe confirmação de convite mesmo se já possui senha',async()=>{
 const id='00000000-0000-4000-8000-000000000001',email='ficticio@example.invalid';let generatedType
 const admin={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{workspace_id:'fake'}})})})}),auth:{admin:{generateLink:async({type})=>{generatedType=type;return{data:{properties:{hashed_token:'fixture-only'}}}}}}}
 const caller={rpc:async name=>({data:name==='hub_prepare_invite_mail'?{email,workspace_name:'Espaço fictício',expires_at:'2026-12-30T12:00:00Z',password_ready:true,email_confirmed:false}:[{id,state:'pending',recipient_email:email}]})}
 const result=await deliverInvite({admin,caller,inviteId:id,config:inviteMailConfig({HUB_AUTH_MAIL_MODE:'mailpit',SUPABASE_URL:'http://127.0.0.1:54321',HUB_AUTH_PORTAL_URL:'http://127.0.0.1:4181/'}),fetcher:async()=>({ok:true,status:200})})
 assert.equal(result.state,'accepted');assert.equal(generatedType,'invite')
})
