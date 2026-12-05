import{brandEmail}from'./brand-email.mjs'
const local=host=>['127.0.0.1','localhost','host.docker.internal','kong','inbucket'].includes(host)
const fake=email=>/^[^\s<>]+@example\.invalid$/i.test(email)
export function inviteMailConfig(env){
 const mode=env.HUB_AUTH_MAIL_MODE||'off'
 if(mode==='off')return {mode}
 const portal=new URL(env.HUB_AUTH_PORTAL_URL||'https://hub.decifaz.com.br/'),from=env.HUB_AUTH_MAIL_FROM||'acesso@example.invalid'
 if(portal.username||portal.password||portal.search||portal.hash||portal.pathname!=='/'||!/^https?:$/.test(portal.protocol)||portal.protocol!=='https:'&&!local(portal.hostname)||! /^[^\s<>]+@[^\s<>]+\.[^\s<>]+$/.test(from))throw Error('configuration')
 if(mode==='mailpit'){
  const target=new URL(env.HUB_AUTH_MAILPIT_URL||'http://127.0.0.1:54324')
  if(!local(new URL(env.SUPABASE_URL).hostname)||!local(portal.hostname)||!local(target.hostname)||target.protocol!=='http:'||!fake(from))throw Error('sandbox_guard')
  return{mode,portal:portal.href,from,target:target.origin}
 }
 if(mode!=='resend'||env.HUB_AUTH_REAL_SEND!=='approved'||!env.HUB_AUTH_RESEND_KEY)throw Error('configuration')
 return{mode,portal:portal.href,from,key:env.HUB_AUTH_RESEND_KEY,target:'https://api.resend.com'}
}
export async function deliverInvite({caller,admin,inviteId,config,fetcher=fetch}){
 if(config.mode==='off')return{state:'disabled'}
 if(!/^[0-9a-f-]{36}$/.test(inviteId??''))return{state:'rejected',code:'invalid_request'}
 const lookup=await admin.from('hub_invites').select('workspace_id').eq('id',inviteId).maybeSingle()
 if(lookup.error||!lookup.data)return{state:'rejected',code:'unavailable'}
 const workspace=lookup.data.workspace_id,prepared=await caller.rpc('hub_prepare_invite_mail',{w:workspace,i:inviteId})
 if(prepared.error||!prepared.data)return{state:'rejected',code:prepared.error?.code==='P0001'?'rate_limit':'authorization'}
 const invitation=prepared.data
 if(config.mode==='mailpit'&&!fake(invitation.email))return{state:'rejected',code:'sandbox_guard'}
 let action=new URL('/?convite='+inviteId,config.portal).href,initial=!invitation.password_ready||!invitation.email_confirmed
 if(initial){
  const type=invitation.email_confirmed?'recovery':'invite',generated=await admin.auth.admin.generateLink({type,email:invitation.email,options:{redirectTo:action}})
  if(generated.error||!generated.data?.properties?.hashed_token)return{state:'rejected',code:'auth_unavailable'}
  const fragment=new URLSearchParams({auth:type,type,token_hash:generated.data.properties.hashed_token,convite:inviteId})
  action=new URL('/#'+fragment.toString(),config.portal).href
 }
 // Recheck current role, issuer and invitation after provisioning, immediately before external IO.
 const checked=await caller.rpc('hub_list_invites',{w:workspace})
 if(checked.error||!checked.data?.some(i=>i.id===inviteId&&i.state==='pending'&&i.recipient_email===invitation.email))return{state:'rejected',code:'authorization'}
 const subject='Decifaz Hub · Convite para a equipe',intro=`Você foi convidado para ${invitation.workspace_name}. ${initial?'Prepare sua senha e complete seu cadastro para continuar.':'Entre com seu e-mail e sua senha para conferir o convite.'}`
 const expires=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Fortaleza'}).format(new Date(invitation.expires_at))
 const details=[`Convite válido até ${expires}, no horário de Fortaleza. O acesso ao espaço depende do aceite explícito.`,...(initial?['O link de definição de senha é pessoal e temporário. Se expirar, peça um novo envio.']:[]),'Se você não conhece este convite, ignore esta mensagem.']
 const envelope={from:config.from,to:invitation.email,subject,text:intro+'\n\n'+action+'\n\n'+details.join('\n'),html:brandEmail({title:'Você foi convidado para a equipe',intro,actionLabel:initial?'Preparar meu acesso':'Conferir convite',actionUrl:action,details})}
 try{
  const response=await fetcher(config.target+(config.mode==='mailpit'?'/api/v1/send':'/emails'),{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json',...(config.mode==='resend'?{Authorization:'Bearer '+config.key}:{})},body:JSON.stringify(config.mode==='resend'?envelope:{From:{Email:config.from,Name:'Decifaz Hub · teste'},To:[{Email:invitation.email}],Subject:subject,Text:envelope.text,HTML:envelope.html})})
  if(response.status===429)return{state:'rejected',code:'rate_limit'}
  if(!response.ok)return{state:response.status>=500?'uncertain':'rejected',code:'provider_unavailable'}
  return{state:'accepted'} // Accepted by provider, never claimed as delivered to the inbox.
 }catch{return{state:'uncertain',code:'network_unknown'}}
}
