import {useEffect,useId,useMemo,useRef,useState} from 'react'
import {Maximize2,Minus,Plus} from 'lucide-react'
import {countryName} from './address-lookup'
import type {Lead} from './domain'
import type {SharedProject} from './pilot-projects'
import {boundsOf,cluster,fit,landBounds,locateProjects,pinRatio,rings,scaleFor,world,type Bounds,type Cluster,type Geocoder,type MapPlace,type MapReferences,type Point,type Unplaced,type ViewBox} from './project-locations'
import {Tag} from './ui'
import './projects-map.css'

type Base={countries:{id:string;d:string}[];states:string[]}
const asset=(name:string)=>import.meta.env.BASE_URL+name
const plural=(count:number,one:string,many:string)=>count+' '+(count===1?one:many)
const projectCount=(places:MapPlace[])=>places.reduce((sum,place)=>sum+place.projects.length,0)

let references:Promise<{base:Base;refs:MapReferences}>|undefined
function loadReferences(){
 references??=Promise.all(['referencias/mapa-base.json','referencias/municipios-centroides.json','referencias/municipios-ibge.json'].map(name=>fetch(asset(name)).then(response=>{if(!response.ok)throw Error(name);return response.json()})))
  .then(([base,centroids,municipalities])=>({base,refs:{centroids,municipalities}}))
 references.catch(()=>{references=undefined})
 return references
}

// Only Argentine localities are geocoded at runtime, and Georef receives only the locality and province.
const georef=new Map<string,Promise<Point|undefined>>()
const geocode:Geocoder=({country,city,region})=>{
 if(country!=='AR')return Promise.resolve(undefined)
 const key=city+'|'+region
 let pending=georef.get(key)
 if(!pending){
  const url=new URL('https://apis.datos.gob.ar/georef/api/v2.0/localidades')
  url.searchParams.set('nombre',city);if(region)url.searchParams.set('provincia',region);url.searchParams.set('max','1');url.searchParams.set('campos','centroide')
  pending=fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)}).then(response=>response.ok?response.json():undefined).then(data=>{
   const centre=data?.localidades?.[0]?.centroide
   return typeof centre?.lon==='number'&&typeof centre?.lat==='number'?[centre.lon,centre.lat] as Point:undefined
  }).catch(()=>{georef.delete(key);return undefined})
  georef.set(key,pending)
 }
 return pending
}

// Teardrop with its tip at (0,0) and the head centred at (0,-0.75s).
const pinPath=(s:number)=>`M0 0C${-0.16*s} ${-0.3*s} ${-0.42*s} ${-0.47*s} ${-0.42*s} ${-0.75*s}A${0.42*s} ${0.42*s} 0 1 1 ${0.42*s} ${-0.75*s}C${0.42*s} ${-0.47*s} ${0.16*s} ${-0.3*s} 0 0Z`
// Closest zoom: about 1.5 degrees of latitude on screen; farthest: the whole world.
const minHeight=1.5
const reducedMotion=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches

export function ProjectsMap({projects,leads,open}:{projects:SharedProject[];leads:Lead[];open:(id:string)=>void}){
 const id=useId()
 const [state,setState]=useState<{base:Base;places:MapPlace[];unplaced:Unplaced[]}|'loading'|'error'>('loading')
 const [attempt,setAttempt]=useState(0)
 const [selected,setSelected]=useState<string[]>([])
 const [mode,setMode]=useState('all')
 const [aspect,setAspect]=useState(16/10)
 const [view,setViewState]=useState<ViewBox>([0,0,1,1])
 const viewRef=useRef(view),canvas=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null),animation=useRef(0)
 const setView=(next:ViewBox)=>{viewRef.current=next;setViewState(next)}
 // The parent rebuilds these arrays on every render; locate again only when a project or its location changes.
 const latest=useRef({projects,leads});latest.current={projects,leads}
 const used=new Set(projects.map(project=>project.lead_id))
 const signature=JSON.stringify([projects.map(project=>[project.proposal_id,project.lead_id,project.status,project.approved.title]),leads.filter(lead=>used.has(lead.id)).map(lead=>[lead.id,lead.name,lead.city,lead.commercial?.country,lead.commercial?.uf,lead.commercial?.address_region,lead.commercial?.municipality_id])])
 useEffect(()=>{
  let live=true
  const {projects,leads}=latest.current
  loadReferences().then(async({base,refs})=>{const located=await locateProjects(projects,leads,refs,geocode);if(live)setState({base,...located})}).catch(()=>{if(live)setState('error')})
  return()=>{live=false}
 },[signature,attempt])

 const ready=typeof state==='object'?state:undefined
 const outlines=useMemo(()=>ready?ready.base.countries.flatMap(country=>rings(country.d)):[],[ready])
 const countries=useMemo(()=>{
  const counts=new Map<string,MapPlace[]>()
  for(const place of ready?.places??[])counts.set(place.country,[...counts.get(place.country)??[],place])
  return [...counts].sort((a,b)=>projectCount(b[1])-projectCount(a[1]))
 },[ready])
 // Each view fixes its projection scale; zooming only moves the viewBox.
 const home=useMemo(()=>{
  const places=ready?.places??[]
  let bounds:Bounds,options={}
  if(mode==='world'){bounds=world;options={pad:1,minSpan:0}}
  else{const chosen=mode==='all'?places:places.filter(place=>place.country===mode);const points=chosen.map(place=>place.point)
   bounds=!points.length?{minLng:-75,maxLng:-34,minLat:-35,maxLat:5}:mode==='all'?boundsOf(points):landBounds(outlines,points)
   if(mode!=='all')options={pad:1.15}}
  const scale=scaleFor(bounds)
  return {scale,viewBox:fit(bounds,scale,aspect,options)}
 },[ready,mode,aspect,outlines])
 useEffect(()=>{cancelAnimationFrame(animation.current);setView(home.viewBox)},[home])
 useEffect(()=>{
  const element=canvas.current;if(!element)return
  const observer=new ResizeObserver(([entry])=>{const {width,height}=entry.contentRect;if(width&&height)setAspect(Math.round(width/height*100)/100)})
  observer.observe(element);return()=>observer.disconnect()
 },[ready])

 const limit=([x,y,width,height]:ViewBox):ViewBox=>{
  const scale=home.scale,maxWidth=(world.maxLng-world.minLng)*scale,next=Math.min(Math.max(width,minHeight*aspect),maxWidth),k=next/width
  const cx=Math.min(Math.max(x+width/2,world.minLng*scale),world.maxLng*scale),cy=Math.min(Math.max(y+height/2,-world.maxLat),-world.minLat)
  return [cx-width*k/2,cy-height*k/2,width*k,height*k]
 }
 const go=(target:ViewBox,animate=true)=>{
  cancelAnimationFrame(animation.current)
  const from=viewRef.current,to=limit(target)
  if(!animate||reducedMotion()){setView(to);return}
  const start=performance.now()
  const step=(now:number)=>{const k=Math.min(1,(now-start)/280),eased=1-(1-k)**3;setView(from.map((value,i)=>value+(to[i]-value)*eased) as unknown as ViewBox);if(k<1)animation.current=requestAnimationFrame(step)}
  animation.current=requestAnimationFrame(step)
 }
 const zoom=(factor:number,around?:[number,number],animate=true)=>{
  const [x,y,width,height]=viewRef.current,[ux,uy]=around??[x+width/2,y+height/2]
  go([ux-(ux-x)*factor,uy-(uy-y)*factor,width*factor,height*factor],animate)
 }
 const toUnits=(clientX:number,clientY:number):[number,number]=>{
  const matrix=svg.current?.getScreenCTM();if(!matrix)return [0,0]
  const point=new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse());return [point.x,point.y]
 }

 // Ctrl/⌘ + wheel (and trackpad pinch, which the browser reports the same way) zooms; plain wheel keeps scrolling the page.
 useEffect(()=>{
  const element=svg.current;if(!element)return
  const wheel=(event:WheelEvent)=>{if(!event.ctrlKey&&!event.metaKey)return;event.preventDefault();zoom(Math.exp(event.deltaY*0.01),toUnits(event.clientX,event.clientY),false)}
  element.addEventListener('wheel',wheel,{passive:false});return()=>element.removeEventListener('wheel',wheel)
 })
 const pointers=useRef(new Map<number,{x:number;y:number}>()),moved=useRef(false)
 const down=(event:React.PointerEvent)=>{pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});moved.current=false}
 const move=(event:React.PointerEvent)=>{
  const active=pointers.current,last=active.get(event.pointerId);if(!last)return
  const next={x:event.clientX,y:event.clientY}
  if(active.size===2){
   const [other]=[...active].filter(([key])=>key!==event.pointerId).map(([,value])=>value)
   const before=Math.hypot(last.x-other.x,last.y-other.y),after=Math.hypot(next.x-other.x,next.y-other.y)
   if(before>0)zoom(before/after,toUnits((next.x+other.x)/2,(next.y+other.y)/2),false)
   moved.current=true
  }else if(moved.current||Math.hypot(next.x-last.x,next.y-last.y)>4){
   if(!moved.current)svg.current?.setPointerCapture(event.pointerId)
   moved.current=true
   const [ax,ay]=toUnits(last.x,last.y),[bx,by]=toUnits(next.x,next.y),[x,y,width,height]=viewRef.current
   go([x-(bx-ax),y-(by-ay),width,height],false)
  }else return
  active.set(event.pointerId,next)
 }
 const up=(event:React.PointerEvent)=>{pointers.current.delete(event.pointerId)}

 const head=(summary?:string)=><div className="panel-head"><div><h2 id={id}>Onde a Decifaz está</h2><p>Cidades com projetos da Decifaz, pela localização do estabelecimento de cada projeto.</p></div>{summary&&<span className="muted">{summary}</span>}</div>
 if(state==='loading')return <section className="panel projects-map" aria-labelledby={id}>{head()}<p role="status">Carregando o mapa…</p></section>
 if(state==='error'||!ready)return <section className="panel projects-map" aria-labelledby={id}>{head()}<p role="alert">O mapa não pôde ser carregado. Os projetos continuam disponíveis em Projetos e entregas.</p><button type="button" className="button" onClick={()=>{setState('loading');setAttempt(n=>n+1)}}>Tentar novamente</button></section>
 if(!projects.length)return <section className="panel projects-map" aria-labelledby={id}>{head()}<p className="muted">Os locais aparecem aqui quando houver projetos abertos a partir de propostas aceitas.</p></section>
 const {base,places,unplaced}=ready,s=view[3]*pinRatio,scale=home.scale
 const groups=cluster(places,scale,s*0.8)
 const current=places.filter(place=>selected.includes(place.key))
 const toggle=(keys:string[])=>setSelected(value=>value.length===keys.length&&keys.every(key=>value.includes(key))?[]:keys)
 const leadName=(project:SharedProject)=>leads.find(lead=>lead.id===project.lead_id)?.name??'Estabelecimento'
 // A group opens by zooming until its places separate; at the closest zoom it lists them instead.
 const openGroup=(group:Cluster)=>{
  const [,,,height]=viewRef.current
  if(height<=minHeight*1.01){toggle(group.places.map(place=>place.key));return}
  go(fit(boundsOf(group.places.map(place=>place.point)),scale,aspect,{pad:2.2,minSpan:minHeight}))
 }
 const choose=(next:string)=>{setMode(next);setSelected([])}
 const modes:[string,string][]=[['all','Todos os locais'],['world','Mundo'],...countries.map(([code,list]):[string,string]=>[code,countryName(code)+' ('+projectCount(list)+')'])]
 return <section className="panel projects-map" aria-labelledby={id}>
  {head(plural(places.length,'local','locais')+' · '+plural(projectCount(places),'projeto','projetos'))}
  <div className="projects-map-modes" role="group" aria-label="Visão do mapa">{modes.map(([key,label])=><button key={key} type="button" className={'button '+(mode===key?'primary':'')} aria-pressed={mode===key} onClick={()=>choose(key)}>{label}</button>)}</div>
  <div className="projects-map-canvas" ref={canvas}>
   <svg ref={svg} viewBox={view.join(' ')} preserveAspectRatio="xMidYMid slice" role="group" aria-label={'Mapa com '+plural(places.length,'local','locais')+' de projetos'}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClickCapture={event=>{if(moved.current){event.stopPropagation();moved.current=false}}}>
    <g transform={`scale(${scale} 1)`} aria-hidden="true">
     {base.countries.map((country,index)=><path key={country.id+index} d={country.d} className="map-country" vectorEffect="non-scaling-stroke"/>)}
     <path d={base.states.join('')} className="map-states" vectorEffect="non-scaling-stroke"/>
    </g>
    {groups.sort((a,b)=>b.point[1]-a.point[1]).map(group=>{
     const single=group.places.length===1,count=projectCount(group.places),active=group.places.some(place=>selected.includes(place.key))
     const label=single?group.places[0].label+': '+plural(count,'projeto','projetos'):plural(group.places.length,'local próximo','locais próximos')+' ('+group.places.map(place=>place.label).join(', ')+'): '+plural(count,'projeto','projetos')
     const act=()=>single?toggle([group.places[0].key]):openGroup(group)
     return <g key={group.key} className={'map-pin'+(active?' selected':'')+(single?'':' group')} transform={`translate(${group.point[0]*scale} ${-group.point[1]})`} role="button" tabIndex={0} aria-pressed={single?active:undefined} aria-label={label}
      onClick={act} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();act()}}}>
      <title>{single?group.places[0].label+' · '+plural(count,'projeto','projetos'):group.places.map(place=>place.label).join(' · ')+' — clique para aproximar'}</title>
      <circle className="map-pulse" cy={-0.75*s} r={0.5*s}/>
      <path className="map-pin-body" d={pinPath(s)}/>
      <image href={asset('identidade/simbolo-selo.svg')} x={-0.3*s} y={-1.05*s} width={0.6*s} height={0.6*s}/>
      {count>1&&<g className="map-count"><circle cx={0.4*s} cy={-1.1*s} r={0.24*s}/><text x={0.4*s} y={-1.1*s} fontSize={0.28*s} textAnchor="middle" dominantBaseline="central">{count}</text></g>}
     </g>
    })}
   </svg>
   <div className="projects-map-zoom">
    <button type="button" className="icon" aria-label="Aproximar" onClick={()=>zoom(0.6)}><Plus size={16}/></button>
    <button type="button" className="icon" aria-label="Afastar" onClick={()=>zoom(1/0.6)}><Minus size={16}/></button>
    <button type="button" className="icon" aria-label="Voltar ao enquadramento da visão" onClick={()=>go(home.viewBox)}><Maximize2 size={16}/></button>
   </div>
  </div>
  <p className="muted projects-map-hint">Arraste para mover. Use os botões, a pinça ou Ctrl + rolagem para aproximar. Pinos próximos se juntam e mostram o total de projetos.</p>
  <div className="projects-map-places">
   <ul aria-label="Locais com projetos">{places.map(place=><li key={place.key}><button className="text-button" aria-pressed={selected.includes(place.key)} onClick={()=>toggle([place.key])}>{place.label}</button><Tag>{plural(place.projects.length,'projeto','projetos')}</Tag></li>)}</ul>
   {current.length>0&&<div className="projects-map-detail" aria-live="polite">{current.map(place=><div key={place.key}><h3>{place.label}</h3><ul>{place.projects.map(project=><li key={project.proposal_id}><button className="text-button" onClick={()=>open(project.proposal_id)}>{project.approved.title}</button><small>{leadName(project)} · {project.status}</small></li>)}</ul></div>)}</div>}
  </div>
  {unplaced.length>0&&<details className="projects-map-missing"><summary>{plural(unplaced.length,'projeto sem posição','projetos sem posição')} no mapa</summary><p className="muted">Informe a cidade e a UF do estabelecimento, ou escolha o município sugerido, para incluir o projeto.</p><ul>{unplaced.map(({project,reason})=><li key={project.proposal_id}><button className="text-button" onClick={()=>open(project.proposal_id)}>{project.approved.title}</button><small>{reason}</small></li>)}</ul></details>}
 </section>
}
