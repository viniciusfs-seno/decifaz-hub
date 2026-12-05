import{useEffect,useState,type FormEvent,type ReactNode}from'react'
import type{Session,SupabaseClient}from'@supabase/supabase-js'
import{Eye,EyeOff,LockKeyhole,ArrowLeft}from'lucide-react'
import{WorkflowForm}from'./workflow-form'
import{AccountProfile,type AccountProfileRecord}from'./account-profile'
import{AccessFrame}from'./account-layout'
import{parseAccountReturn,authRedirect,accountExpansionMissing}from'./account-return'
import './account-access.css'

type AccountStatus={enforced:boolean;eligible:boolean;password_ready:boolean;password_session:boolean;profile:AccountProfileRecord|null;legacy?:boolean}
type Mode='login'|'recovery'|'password'
export function AccountAccess({client,children}:{client:SupabaseClient|null;children:(session:Session,openProfile?:()=>void)=>ReactNode}){
 const[session,setSession]=useState<Session|null>(),[loaded,setLoaded]=useState<{userId:string;token:string;value:AccountStatus}>(),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[edit,setEdit]=useState(false)
 const status=loaded&&loaded.userId===session?.user.id&&loaded.token===session.access_token?loaded.value:undefined
 const[mode,setMode]=useState<Mode>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[visible,setVisible]=useState(false)
 const[returned,setReturned]=useState(()=>{const r=parseAccountReturn(location.href);if(r.clean!==location.href)history.replaceState(null,'',r.clean);return r.result})
 useEffect(()=>{if(!client)return;let live=true;void client.auth.getSession().then(r=>{if(live)setSession(r.data.session)});const{data}=client.auth.onAuthStateChange((event,next)=>{setSession(next);if(event==='PASSWORD_RECOVERY')setMode('password')});return()=>{live=false;data.subscription.unsubscribe()}},[client])
 useEffect(()=>{let live=true;setLoaded(undefined);if(session&&client)void client.rpc('hub_account_status').then(r=>{if(!live)return;const legacy=accountExpansionMissing(r.error);if(r.error&&!legacy)setError('Não foi possível conferir seu cadastro. Tente novamente.');else{setLoaded({userId:session.user.id,token:session.access_token,value:legacy?{enforced:false,eligible:false,password_ready:true,password_session:false,profile:null,legacy:true}:r.data});setError('')}});return()=>{live=false}},[client,session?.user.id,session?.access_token,retry])
 useEffect(()=>{if(session===null&&mode==='password'){setMode('recovery');setPassword('');setConfirmation('');setError('Sua sessão expirou. Solicite um novo e-mail para definir sua senha.')}},[session,mode])
 function changeMode(next:Mode){setMode(next);setError('');setNotice('');setPassword('');setConfirmation('');setVisible(false)}
 async function signOut(){setPassword('');setConfirmation('');setEdit(false);setReturned(null);changeMode('login');await client?.auth.signOut()}
 async function verify(){if(!returned||'invalid'in returned||!client)return;setBusy(true);setError('');try{const{data,error}=await client.auth.verifyOtp({token_hash:returned.tokenHash,type:returned.type});if(error||!data.session){setReturned({invalid:true});return}if(returned.type==='email_change'){setNotice('E-mail confirmado. Entre com sua senha.');await client.auth.signOut();changeMode('login')}else changeMode('password');setReturned(null)}catch{setError('Não foi possível confirmar o link. Confira a conexão e tente novamente.')}finally{setBusy(false)}}
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||!client)return;setBusy(true);setError('');setNotice('')
  try{
   if(mode==='recovery'){
    const{error}=await client.auth.resetPasswordForEmail(email.trim(),{redirectTo:authRedirect(import.meta.env.VITE_HUB_CANONICAL_URL||location.origin)})
    if(error&&error.status===429)setError('Muitas solicitações. Aguarde um minuto e tente novamente.')
    else if(error)setError('Não foi possível solicitar a alteração. Tente novamente em instantes.')
    else setNotice('Se este e-mail tiver acesso autorizado, você receberá as instruções para definir sua senha. Confira também o spam.')
   }else if(mode==='password'||session&&status?.enforced&&!status.password_ready){
    if(password.length<12||password!==confirmation){setError(password.length<12?'Use pelo menos 12 caracteres.':'As senhas precisam ser iguais.');return}
    const target=session?.user.email;if(!target)throw Error()
    const changed=await client.auth.updateUser({password});if(changed.error){setError('Não foi possível definir a senha. Solicite um novo e-mail de recuperação e tente novamente.');return}
    await client.auth.signOut({scope:'others'})
    const signed=await client.auth.signInWithPassword({email:target,password});if(signed.error){await signOut();setNotice('Senha definida. Entre com seu e-mail e a nova senha.');return}
    setPassword('');setConfirmation('');setMode('login');setNotice('Senha definida. Complete seu cadastro para continuar.');setRetry(x=>x+1)
   }else{
    const target=session?.user.email??email.trim(),signed=await client.auth.signInWithPassword({email:target,password})
    if(signed.error){setError('E-mail ou senha inválidos. Confira os dados ou use Esqueci minha senha.');return}
    setPassword('');setNotice('');setRetry(x=>x+1)
   }
  }catch{setError('Não foi possível concluir. Confira sua conexão e tente novamente.')}finally{setBusy(false)}
 }
 if(!client)return <AccessFrame title="Acesso indisponível"><p role="alert">Não foi possível carregar a configuração do portal. Tente novamente mais tarde.</p></AccessFrame>
 if(returned){return <AccessFrame title={'invalid'in returned?'Este link não está disponível':'Confirme seu acesso'}><p>{'invalid'in returned?'O link pode ter expirado ou já ter sido utilizado. Solicite uma nova recuperação de senha ou um novo convite.':'Continue para validar o link e preparar sua senha. Nenhum convite será aceito automaticamente.'}</p>{error&&<p role="alert">{error}</p>}{'invalid'in returned?<button className="button primary" onClick={()=>{setReturned(null);changeMode('recovery')}}>Solicitar novo e-mail</button>:<button className="button primary" disabled={busy} onClick={()=>void verify()}>{busy?'Validando…':'Continuar com segurança'}</button>}</AccessFrame>}
 if(session===undefined)return <AccessFrame title="Preparando seu acesso"><p role="status">Conferindo a sessão…</p></AccessFrame>
 if(session&&!status)return <AccessFrame title="Conferindo seu cadastro">{error?<><p role="alert">{error}</p><button className="button" onClick={()=>{setError('');setRetry(x=>x+1)}}>Tentar novamente</button><button className="text-button" onClick={()=>void signOut()}>Sair</button></>:<p role="status">Um instante…</p>}</AccessFrame>
 if(session&&status?.enforced&&!status.eligible)return <AccessFrame title="Acesso por convite"><p>Esta conta não tem um vínculo ativo nem convite válido para o Hub. Procure a Administração para conferir seu acesso.</p><button className="button" onClick={()=>void signOut()}>Usar outra conta</button></AccessFrame>
 const settingPassword=mode!=='recovery'&&(mode==='password'||Boolean(session&&status?.enforced&&!status.password_ready)),needsPasswordLogin=Boolean(session&&status&&!status.password_session&&(status.enforced||edit))
 if(session&&status&&mode==='login'&&!settingPassword&&!needsPasswordLogin&&(status.enforced&&!status.profile||edit))return <AccountProfile key={session.user.id} client={client} session={session} initial={status.profile} required={!status.profile} saved={()=>{setEdit(false);setRetry(x=>x+1)}} leave={()=>void signOut()} close={edit&&status.profile?()=>setEdit(false):undefined}/>
 if(session&&status&&mode==='login'&&!settingPassword&&!needsPasswordLogin)return <>{children(session,status.legacy?undefined:()=>setEdit(true))}</>
 const recovering=mode==='recovery',title=settingPassword?'Escolha sua senha':recovering?'Recuperar acesso':'Entre no Decifaz Hub'
 return <AccessFrame title={title} description={settingPassword?'Crie uma senha pessoal. Depois, vamos completar seu perfil de trabalho.':recovering?'Serve também para o primeiro acesso de quem já tem uma conta autorizada.':'Use seu e-mail e sua senha para acessar o espaço da equipe.'}>
 <WorkflowForm className="access-form" onSubmit={submit} aria-busy={busy}>
 {!settingPassword&&<label>E-mail<input type="email" required autoComplete="username" value={session?.user.email??email} readOnly={Boolean(session)} onChange={e=>setEmail(e.target.value)}/></label>}
 {!recovering&&<><label>{settingPassword?'Nova senha':'Senha'}<span className="password-control"><input type={visible?'text':'password'} required minLength={settingPassword?12:undefined} autoComplete={settingPassword?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/><button type="button" className="password-toggle" aria-label={visible?'Ocultar senha':'Mostrar senha'} aria-pressed={visible} onClick={()=>setVisible(x=>!x)}>{visible?<EyeOff size={20}/>:<Eye size={20}/>}</button></span></label>{settingPassword&&<><p className="field-help">Pelo menos 12 caracteres. Uma frase com palavras diferentes pode ser mais fácil de lembrar.</p><label>Repita a nova senha<input required type={visible?'text':'password'} autoComplete="new-password" minLength={12} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label></>}</>}
 {error&&<p role="alert" className="access-feedback error">{error}</p>}{notice&&<p role="status" className="access-feedback">{notice}</p>}
 <button className="button primary" disabled={busy}>{busy?'Aguarde…':settingPassword?'Definir senha e continuar':recovering?'Enviar instruções':'Entrar'}</button>
 </WorkflowForm>
 {recovering?<button className="text-button access-back" onClick={()=>changeMode('login')}><ArrowLeft size={16}/>Voltar para entrar</button>:!settingPassword&&<button className="text-button" onClick={()=>changeMode('recovery')}>Esqueci minha senha ou é meu primeiro acesso</button>}
 {settingPassword&&<button className="text-button" onClick={()=>{setEmail(session?.user.email??'');changeMode('recovery')}}>Solicitar um novo e-mail de recuperação</button>}
 {session&&<button className="text-button" onClick={()=>void signOut()}>Usar outra conta</button>}
 <p className="access-help"><LockKeyhole size={17} aria-hidden="true"/>Novos integrantes precisam de convite da Administração.</p>
 </AccessFrame>
}
