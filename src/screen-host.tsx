import {screenRpc} from './screen-rpc'
import {useEffect,useRef,useState} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {screenDescription,receiveIce,screenConfiguration,screenIce,screenSecret,type HostScreen} from './screen-peer'
import {constrainScreen,constrainScreenSender,relayScreen,screenCaptureSettings,screenLimits,screenRoute,screenSenderSettings,type ScreenRoute} from './screen-profile'

// One peer per approved viewer. The first attempt is direct (STUN only); the relay is requested only if it fails.
type Peer={peer:RTCPeerConnection;epoch?:number;answered:boolean;retryAt:number;ice:RTCIceCandidateInit[];seen:Set<string>;relay:boolean;route?:ScreenRoute;relayUntil?:number;expired?:boolean}
type Current={id:string;secret:string;stream:MediaStream;endsAt:number;relayConfig?:RTCConfiguration|null;peers:Map<string,Peer>;failAt:number;confirmed:number;closed:boolean}
const directWait=15000

export function ScreenHost({client,workspace,meeting}:{client:SupabaseClient;workspace:string;meeting:string}){
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false),[session,setSession]=useState<HostScreen>(),[active,setActive]=useState(false),[notice,setNotice]=useState('')
 const [profile,setProfile]=useState(''),[remaining,setRemaining]=useState(screenLimits.minutes*60),[routes,setRoutes]=useState<Record<string,string>>({})
 const current=useRef<Current|undefined>(undefined)
 const rpc=(name:string,args:Record<string,unknown>)=>screenRpc(client,name,args).then(r=>{if(!r.error&&current.current)current.current.confirmed=Date.now();return r})
 const mounted=useRef(true)
 const video=useRef<HTMLVideoElement>(null)
 const inviteExpired=Boolean(session&&Date.parse(session.invite_until)<Date.now())
 const supported=typeof navigator.mediaDevices?.getDisplayMedia==='function'&&typeof RTCPeerConnection!=='undefined'
 const route=(viewer:string,text:string)=>setRoutes(old=>({...old,[viewer]:text}))
 function release(c:Current){c.peers.forEach(p=>p.peer.close());c.peers.clear();c.stream.getTracks().forEach(t=>t.stop())}
 async function stop(reason='Compartilhamento encerrado. O link não pode ser reutilizado.'){const c=current.current;if(!c||c.closed)return;c.closed=true;release(c);if(video.current)video.current.srcObject=null;current.current=undefined;setActive(false);setSession(undefined);setRoutes({});setStatus(reason);const r=await rpc('hub_screen_host',{s:c.id,action:'stop'});if(r.error)setNotice('A captura foi encerrada. Sem rede, o convite expira no servidor após até 45 segundos sem confirmação.')}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;const c=current.current;if(c&&!c.closed){c.closed=true;release(c);void rpc('hub_screen_host',{s:c.id,action:'stop'}).then(()=>{})}current.current=undefined}},[client,workspace,meeting])
 useEffect(()=>{if(video.current)video.current.srcObject=current.current?.stream??null},[active])
 async function start(){
  if(busy||current.current)return;setBusy(true);setNotice('');setStatus('Escolha a tela, janela ou aba no navegador.');let stream:MediaStream|undefined
  try{stream=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1920},height:{ideal:1080},frameRate:{ideal:15}},audio:false});if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return}const accepted=await constrainScreen(stream.getVideoTracks()[0]);if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return}setProfile(`${accepted.width} × ${accepted.height} · ${accepted.fps} FPS aceitos na captura`);const id=crypto.randomUUID(),secret=screenSecret();const r=await rpc('hub_screen_start',{w:workspace,m:meeting,s:id,credential:secret});if(r.error)throw Error(r.error.message?.startsWith('Limite de compartilhamento')?'screen-capacity':'server');if(!stream.getVideoTracks().some(t=>t.readyState==='live')){stream.getTracks().forEach(t=>t.stop());await rpc('hub_screen_host',{s:id,action:'stop'});setStatus('A fonte foi encerrada antes de iniciar. Escolha uma nova fonte para compartilhar.');return}if(!mounted.current){stream.getTracks().forEach(t=>t.stop());void rpc('hub_screen_host',{s:id,action:'stop'}).then(()=>{});return}current.current={id,secret,stream,endsAt:Date.parse(r.data.ends_at),peers:new Map(),failAt:0,confirmed:Date.now(),closed:false};stream.getVideoTracks()[0].addEventListener('ended',()=>{void stop()},{once:true});setActive(true);setStatus('Captura local iniciada. Copie o convite e aprove quem vai assistir.');setSession({...r.data,state:'open',viewers:[]})}
  catch(e){stream?.getTracks().forEach(t=>t.stop());setStatus(e instanceof Error&&e.message==='screen-profile'?'Este navegador não confirmou o perfil de vídeo. A captura foi encerrada; use a chamada externa.':e instanceof Error&&e.message==='screen-capacity'?'Já existe um compartilhamento ativo no Hub. Encerre-o ou aguarde ele terminar para tentar novamente.':e instanceof DOMException&&e.name==='NotAllowedError'?'Seleção cancelada ou permissão recusada. Você pode tentar novamente.':'Não foi possível iniciar. Confira navegador, sessão, acesso à reunião e conexão. Nenhuma transmissão está ativa.')}
  finally{setBusy(false)}
 }
 // Opens (or reopens) the peer for one viewer. A failed direct attempt is retried once through the relay.
 async function negotiate(c:Current,viewer:string,relay:boolean,alive:()=>boolean){
  c.peers.get(viewer)?.peer.close()
  let config=screenIce
  if(relay){
   if(c.relayConfig===undefined){const issued=await screenConfiguration(client,{s:c.id});if(!alive())return;c.relayConfig=issued.relay?issued.config:null}
   if(c.relayConfig)config=c.relayConfig;else route(viewer,'Conexão direta indisponível e sem retransmissão. Use a chamada externa.')
  }
  const peer=new RTCPeerConnection(config),p:Peer={peer,answered:false,retryAt:Date.now()+(relay?30000:directWait),ice:[],seen:new Set(),relay}
  c.peers.set(viewer,p);peer.onicecandidate=e=>{if(c.peers.get(viewer)===p&&e.candidate?.candidate)p.ice.push(e.candidate.toJSON())}
  peer.onconnectionstatechange=()=>{if(c.peers.get(viewer)!==p)return;if(peer.connectionState==='connected')void detectRoute(c,viewer,p);else if(['failed','disconnected'].includes(peer.connectionState))route(viewer,'Conexão interrompida. Tentando reconectar…')}
  c.stream.getTracks().forEach(track=>peer.addTrack(track,c.stream));route(viewer,relay?'Tentando pela retransmissão…':'Conectando direto…')
  await peer.setLocalDescription(await peer.createOffer());if(!alive()||c.closed||c.peers.get(viewer)!==p)return
  const sender=peer.getSenders().find(s=>s.track?.kind==='video');if(!sender)throw Error('screen-profile')
  await constrainScreenSender(sender,'direct');if(!alive()||c.closed||c.peers.get(viewer)!==p)return
  const offered=await rpc('hub_screen_host',{s:c.id,action:'offer',viewer,payload:screenDescription(peer)});if(offered.error)throw Error('offer')
  p.epoch=(offered.data as HostScreen).viewers.find(v=>v.id===viewer)?.offer_epoch
 }
 async function detectRoute(c:Current,viewer:string,p:Peer){
  const found=await screenRoute(p.peer).catch(()=>undefined);if(c.closed||c.peers.get(viewer)!==p||!found)return
  p.route=found
  const sender=p.peer.getSenders().find(s=>s.track?.kind==='video')
  if(found==='relay'){
   p.relayUntil??=Date.now()+relayScreen.seconds*1000
   try{if(sender)await constrainScreenSender(sender,'relay',screenCaptureSettings(c.stream.getVideoTracks()[0]).height)}catch{p.peer.close();route(viewer,'O navegador não confirmou o perfil da retransmissão. Use a chamada externa.');return}
   route(viewer,'Transmitindo pela retransmissão: até 1280 × 720, 5 FPS, por até 5 minutos.')
  }else route(viewer,'Transmitindo direto, sem custo de retransmissão.')
 }
 useEffect(()=>{if(!active)return;let alive=true,timer:ReturnType<typeof setTimeout>
  const isAlive=()=>alive
  async function poll(){const c=current.current;if(!alive||!c||c.closed)return
   try{
    const r=await rpc('hub_screen_host',{s:c.id});if(r.error)throw Error('network');if(!alive||current.current!==c)return
    if(r.data.state==='ended'){await stop('Sessão encerrada pelo servidor: prazo, autorização ou confirmação expirou. Inicie uma nova sessão se ainda tiver acesso.');return}const data=r.data as HostScreen;setSession(data)
    const approved=data.viewers.filter(v=>v.state==='approved')
    for(const [id,p] of c.peers)if(!approved.some(v=>v.id===id)){p.peer.close();c.peers.delete(id)}
    for(const viewer of approved){
     const p=c.peers.get(viewer.id)
     if(p?.expired)continue
     // A peer that never connected (or failed) is reopened; a direct route that worked once retries direct first.
     const stalled=p&&Date.now()>p.retryAt&&(p.peer.connectionState==='failed'||!p.route&&p.peer.connectionState!=='connected')
     if(!p||stalled){
      try{await negotiate(c,viewer.id,Boolean(p)&&(p!.relay||p!.route!=='direct'),isAlive)}catch(e){if(e instanceof Error&&e.message==='screen-profile'){await stop('O navegador não confirmou os controles de vídeo. Compartilhamento encerrado; use a chamada externa.');return}c.peers.get(viewer.id)?.peer.close();c.peers.delete(viewer.id);throw e}
      if(!alive||c.closed)return;continue
     }
     if(viewer.answer&&viewer.epoch===p.epoch&&!p.answered){await p.peer.setRemoteDescription(viewer.answer);p.answered=true}
     if(p.epoch){if(p.ice.length){const batch=p.ice.slice(0,40);const sent=await rpc('hub_screen_host',{s:c.id,action:'ice',viewer:viewer.id,payload:{epoch:p.epoch,candidates:batch}});if(sent.error)throw Error('ice');p.ice.splice(0,batch.length)}if(viewer.epoch===p.epoch)await receiveIce(p.peer,viewer.candidates??[],p.seen)}
    }
    const live=[...c.peers.values()].filter(p=>p.peer.connectionState==='connected').length
    setStatus(live?`Transmitindo para ${live} ${live===1?'espectador':'espectadores'}.`:approved.length?'Conectando aos espectadores aprovados…':'Captura local ativa. Aguardando aprovação de um espectador.')
    c.failAt=0
   }catch{if(!alive||c.closed)return;if(c.failAt===0)c.failAt=Date.now();setStatus('Sem confirmação do servidor. Tentando recuperar a conexão…');if(Date.now()-c.failAt>12000){await stop();return}}
   if(alive)timer=setTimeout(()=>{void poll()},2000)
  }void poll();return()=>{alive=false;clearTimeout(timer)}
 },[active,client])
 useEffect(()=>{if(!active)return;const watchdog=setInterval(()=>{const c=current.current;if(!c||c.closed)return
  setRemaining(Math.max(0,Math.ceil((c.endsAt-Date.now())/1000)))
  if(Date.now()>=c.endsAt){void stop(`Limite de ${screenLimits.minutes} minutos atingido. Captura encerrada e recursos liberados.`);return}
  try{screenCaptureSettings(c.stream.getVideoTracks()[0]);for(const p of c.peers.values()){const sender=p.peer.getSenders().find(s=>s.track?.kind==='video');if(p.answered&&sender&&p.route)screenSenderSettings(sender,p.route)}}catch{void stop('O perfil de vídeo deixou de ser confirmado. A captura foi encerrada; use a chamada externa.');return}
  // The relay credential lasts 5 minutes; official clients also close the relayed peer on time.
  for(const [viewer,p] of c.peers)if(p.relayUntil&&Date.now()>=p.relayUntil&&!p.expired){p.expired=true;p.peer.close();route(viewer,'Limite de 5 minutos pela retransmissão atingido. Para continuar, use a chamada externa.')}
  if(Date.now()-c.confirmed>15000){setNotice('Sem confirmação de autorização por 15 segundos. A captura foi interrompida.');void stop()}
 },500);return()=>clearInterval(watchdog)},[active,client])
 async function decide(viewer:string,action:'approve'|'deny'){const c=current.current;if(!c||busy)return;setBusy(true);setNotice('');try{const r=await rpc('hub_screen_host',{s:c.id,action,viewer});if(r.error){setNotice(action==='approve'?`Não foi possível permitir. O limite é de ${screenLimits.viewers} espectadores e o convite vale ${screenLimits.inviteMinutes} minutos.`:'Não foi possível alterar a entrada. Atualize a sessão ou gere um novo convite.');return}setSession(r.data)}finally{setBusy(false)}}
 async function copy(){const c=current.current;if(!c)return;try{await navigator.clipboard.writeText(location.origin+'/assistir#'+c.id+'.'+c.secret);setNotice('Convite copiado. Envie apenas a quem vai assistir; o link é uma credencial.')}catch{setNotice('O navegador não permitiu copiar. Autorize a área de transferência e tente novamente.')}}
 return <section className="screen-share panel" aria-label="Compartilhar tela por link"><h4>Tela por link · Experimental <span className="tag">até {screenLimits.viewers} espectadores</span></h4><p>Até {screenLimits.viewers} pessoas assistem à fonte que você escolher, sem acesso ao portal. Confira a fonte antes de transmitir: uma tela inteira pode mostrar notas internas e notificações. Prefira uma aba preparada. Aprove cada entrada somente depois de confirmar com a pessoa. O nome informado não comprova identidade.</p><p className="view-hint">O vídeo vai direto do seu navegador para cada espectador, sem custo: até 1920 × 1080 e 15 FPS, por até {screenLimits.minutes} minutos. Cada espectador usa parte do seu upload. Só quando a rede impede a conexão direta entra a retransmissão, limitada a 1280 × 720, 5 FPS e 5 minutos. Áudio ainda não homologado e não é capturado.</p>
  {!supported&&<p role="status">Este navegador não permite iniciar captura aqui. Use Chrome ou Edge no computador com HTTPS, ou a chamada externa.</p>}
  <div className="actions">{active?<><button type="button" className="button" disabled={inviteExpired} onClick={()=>void copy()}>Copiar convite para assistir</button><button type="button" className="button danger" onClick={()=>void stop()}>Encerrar compartilhamento</button></>:<button type="button" className="button primary" disabled={!supported||busy} onClick={()=>void start()}>{busy?'Iniciando…':'Compartilhar tela por link'}</button>}</div>
  {inviteExpired&&<p role="status">Convite expirado. Quem já foi aprovado pode continuar; encerre e inicie novamente para convidar outra pessoa.</p>}{status&&<p role="status">{status}</p>}{notice&&<p role="status">{notice}</p>}
  {active&&<><p className="view-hint">{profile}. Tempo restante: {Math.floor(remaining/60)}min {remaining%60}s.</p><video className="screen-preview" ref={video} autoPlay muted playsInline aria-label="Prévia local da fonte escolhida"/><p className="view-hint">Prévia local; só há transmissão quando o estado de cada espectador confirmar conexão. Convite: {screenLimits.inviteMinutes} minutos. Sair desta ficha encerra a captura.</p><ul>{session?.viewers.filter(v=>v.state!=='denied').map(v=><li key={v.id}><strong>{v.name}</strong> · {v.state==='pending'?'Solicitou entrada':routes[v.id]??(Date.now()-Date.parse(v.seen_at)<15000?'Aprovado · conectado à sala':'Aprovado · sem confirmação recente')} <div className="actions">{v.state==='pending'&&<button type="button" className="button" disabled={busy||inviteExpired} onClick={()=>void decide(v.id,'approve')}>Permitir assistir</button>}<button type="button" className="button" disabled={busy} onClick={()=>void decide(v.id,'deny')}>{v.state==='pending'?'Recusar':'Remover espectador'}</button></div></li>)}</ul></>}
 </section>
}
