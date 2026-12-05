export type AccountReturn={type:'invite'|'recovery'|'email_change';tokenHash:string;invite?:string}|{invalid:true}|null
export function accountExpansionMissing(error:{code?:string;message?:string}|null){return error?.code==='PGRST202'&&Boolean(error.message?.includes('hub_account_status'))}
export function parseAccountReturn(href:string):{result:AccountReturn;clean:string}{
 const url=new URL(href),hash=new URLSearchParams(url.hash.replace(/^#/,'')),query=url.searchParams
 const credentials=['token_hash','access_token','refresh_token','code','error','error_code','error_description']
 const hasAuth=credentials.some(key=>hash.has(key)||query.has(key))
 if(!hasAuth)return {result:null,clean:href}
 const tokenHash=hash.get('token_hash')??query.get('token_hash'),type=hash.get('type')??query.get('type')
 const invite=hash.get('convite')??query.get('convite')
 for(const key of ['token_hash','access_token','refresh_token','expires_in','expires_at','token_type','type','auth','code','error','error_code','error_description'])query.delete(key)
 url.hash='';if(invite&&/^[a-f0-9-]{36}$/.test(invite))query.set('convite',invite)
 return {clean:url.href,result:tokenHash&&/^[a-f0-9]{32,128}$/i.test(tokenHash)&&['invite','recovery','email_change'].includes(type??'')?{type:type as 'invite'|'recovery'|'email_change',tokenHash,...(invite?{invite}:{})}:{invalid:true}}
}

export function authRedirect(origin:string){
 const url=new URL(origin)
 if(url.username||url.password||url.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(url.hostname))throw Error('Origem de acesso inválida')
 return new URL('/',url.origin).href
}
