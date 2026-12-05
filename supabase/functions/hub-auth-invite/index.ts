import{createClient}from'npm:@supabase/supabase-js@2.119.0'
import{deliverInvite,inviteMailConfig}from'../_shared/auth-invite.mjs'

Deno.serve(async request=>{
 let config;try{config=inviteMailConfig(Deno.env.toObject())}catch{return Response.json({state:'disabled'},{status:503})}
 const origin=request.headers.get('origin'),portal=config.portal?new URL(config.portal).origin:null
 const headers={'Cache-Control':'no-store','Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type','Access-Control-Allow-Methods':'POST,OPTIONS',...(origin&&origin===portal?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}
 const response=(value:unknown,status=200)=>Response.json(value,{headers,status})
 if(origin&&origin!==portal)return response({error:'Origem não permitida'},403)
 if(request.method==='OPTIONS')return new Response(null,{headers})
 if(request.method!=='POST')return response({error:'Método inválido'},405)
 const authorization=request.headers.get('authorization'),key=request.headers.get('apikey')
 if(!authorization?.startsWith('Bearer ')||!key?.startsWith('sb_publishable_'))return response({error:'Sessão necessária'},401)
 const endpoint=Deno.env.get('SUPABASE_URL')!,caller=createClient(endpoint,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}})
 const{data,error}=await caller.auth.getUser(authorization.slice(7));if(error||!data.user)return response({error:'Sessão inválida'},401)
 if(config.mode==='off')return response({state:'disabled'},503)
 try{
  const body=await request.json();if(!body||Object.keys(body).some(k=>k!=='invite_id'))return response({state:'rejected',code:'invalid_request'},400)
  const admin=createClient(endpoint,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}})
  const result=await deliverInvite({caller,admin,inviteId:body.invite_id,config})
  return response(result,result.state==='accepted'?200:result.code==='rate_limit'?429:result.state==='uncertain'?503:403)
 }catch{return response({state:'rejected',code:'unavailable'},503)}
})
