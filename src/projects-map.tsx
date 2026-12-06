import {useEffect,useId,useMemo,useRef,useState} from 'react'
import type {Lead} from './domain'
import type {SharedProject} from './pilot-projects'
import {frame,locateProjects,type Geocoder,type MapPlace,type MapReferences,type Point,type Unplaced} from './project-locations'
import {Tag} from './ui'
import './projects-map.css'

type Base={countries:{id:string;d:string}[];states:string[]}
const asset=(name:string)=>import.meta.env.BASE_URL+name
const plural=(count:number,one:string,many:string)=>count+' '+(count===1?one:many)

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

export function ProjectsMap({projects,leads,open}:{projects:SharedProject[];leads:Lead[];open:(id:string)=>void}){
 const id=useId()
 const [state,setState]=useState<{base:Base;places:MapPlace[];unplaced:Unplaced[]}|'loading'|'error'>('loading')
 const [selected,setSelected]=useState<string>()
 // The parent rebuilds these arrays on every render; locate again only when a project or its location changes.
 const latest=useRef({projects,leads});latest.current={projects,leads}
 const used=new Set(projects.map(project=>project.lead_id))
 const signature=JSON.stringify([projects.map(project=>[project.proposal_id,project.lead_id,project.status,project.approved.title]),leads.filter(lead=>used.has(lead.id)).map(lead=>[lead.id,lead.name,lead.city,lead.commercial?.country,lead.commercial?.uf,lead.commercial?.address_region,lead.commercial?.municipality_id])])
 useEffect(()=>{
  let live=true
  const {projects,leads}=latest.current
  loadReferences().then(async({base,refs})=>{const located=await locateProjects(projects,leads,refs,geocode);if(live)setState({base,...located})}).catch(()=>{if(live)setState('error')})
  return()=>{live=false}
 },[signature])
 const view=useMemo(()=>typeof state==='object'?frame(state.places.map(place=>place.point)):undefined,[state])
 const head=(summary?:string)=><div className="panel-head"><div><h2 id={id}>Onde a Decifaz está</h2><p>Cidades com projetos da Decifaz, pela localização do estabelecimento de cada projeto.</p></div>{summary&&<span className="muted">{summary}</span>}</div>
 if(state==='loading')return <section className="panel projects-map" aria-labelledby={id}>{head()}<p role="status">Carregando o mapa…</p></section>
 if(state==='error'||!view)return <section className="panel projects-map" aria-labelledby={id}>{head()}<p role="alert">O mapa não pôde ser carregado. Os projetos continuam disponíveis em Projetos e entregas.</p></section>
 const {base,places,unplaced}=state,current=places.find(place=>place.key===selected),located=places.reduce((sum,place)=>sum+place.projects.length,0)
 const toggle=(key:string)=>setSelected(value=>value===key?undefined:key)
 const leadName=(project:SharedProject)=>leads.find(lead=>lead.id===project.lead_id)?.name??'Estabelecimento'
 if(!projects.length)return <section className="panel projects-map" aria-labelledby={id}>{head()}<p className="muted">Os locais aparecem aqui quando houver projetos abertos a partir de propostas aceitas.</p></section>
 const s=view.pin
 return <section className="panel projects-map" aria-labelledby={id}>
  {head(plural(places.length,'local','locais')+' · '+plural(located,'projeto','projetos'))}
  <div className="projects-map-canvas">
   <svg viewBox={view.viewBox.join(' ')} role="group" aria-label={'Mapa com '+plural(places.length,'local','locais')+' de projetos'}>
    <g transform={`scale(${view.scale} 1)`} aria-hidden="true">
     {base.countries.map((country,index)=><path key={country.id+index} d={country.d} className="map-country" vectorEffect="non-scaling-stroke"/>)}
     <path d={base.states.join('')} className="map-states" vectorEffect="non-scaling-stroke"/>
    </g>
    {[...places].sort((a,b)=>b.point[1]-a.point[1]).map(place=>{
     const count=place.projects.length,active=place.key===selected
     return <g key={place.key} className={'map-pin'+(active?' selected':'')} transform={`translate(${place.point[0]*view.scale} ${-place.point[1]})`} role="button" tabIndex={0} aria-pressed={active} aria-label={place.label+': '+plural(count,'projeto','projetos')}
      onClick={()=>toggle(place.key)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle(place.key)}}}>
      <title>{place.label+' · '+plural(count,'projeto','projetos')}</title>
      <circle className="map-pulse" cy={-0.75*s} r={0.5*s}/>
      <path className="map-pin-body" d={pinPath(s)}/>
      <image href={asset('identidade/simbolo-selo.svg')} x={-0.3*s} y={-1.05*s} width={0.6*s} height={0.6*s}/>
      {count>1&&<g className="map-count"><circle cx={0.4*s} cy={-1.1*s} r={0.24*s}/><text x={0.4*s} y={-1.1*s} fontSize={0.28*s} textAnchor="middle" dominantBaseline="central">{count}</text></g>}
     </g>
    })}
   </svg>
  </div>
  <div className="projects-map-places">
   <ul aria-label="Locais com projetos">{places.map(place=><li key={place.key}><button className="text-button" aria-pressed={place.key===selected} onClick={()=>toggle(place.key)}>{place.label}</button><Tag>{plural(place.projects.length,'projeto','projetos')}</Tag></li>)}</ul>
   {current&&<div className="projects-map-detail" aria-live="polite"><h3>{current.label}</h3><ul>{current.projects.map(project=><li key={project.proposal_id}><button className="text-button" onClick={()=>open(project.proposal_id)}>{project.approved.title}</button><small>{leadName(project)} · {project.status}</small></li>)}</ul></div>}
  </div>
  {unplaced.length>0&&<details className="projects-map-missing"><summary>{plural(unplaced.length,'projeto sem posição','projetos sem posição')} no mapa</summary><p className="muted">Informe a cidade e a UF do estabelecimento, ou escolha o município sugerido, para incluir o projeto.</p><ul>{unplaced.map(({project,reason})=><li key={project.proposal_id}><button className="text-button" onClick={()=>open(project.proposal_id)}>{project.approved.title}</button><small>{reason}</small></li>)}</ul></details>}
 </section>
}
