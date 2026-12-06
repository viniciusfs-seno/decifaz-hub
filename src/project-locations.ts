import {countryName} from './address-lookup.ts'
import type {Lead} from './domain.ts'
import type {SharedProject} from './pilot-projects.tsx'

// [longitude, latitude]
export type Point=[number,number]
export type Municipality={id:string;name:string;uf:string}
export type MapReferences={centroids:Record<string,Point>;municipalities:Municipality[]}
export type Geocoder=(query:{country:string;city:string;region:string})=>Promise<Point|undefined>
export type MapPlace={key:string;label:string;point:Point;projects:SharedProject[]}
export type Unplaced={project:SharedProject;reason:string}

const text=(value:unknown)=>typeof value==='string'?value.trim():''
const fold=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR')

// Brazilian locations resolve offline: the saved IBGE code first, then a unique name match within the UF.
export function brazilianMunicipality(city:string,uf:string,saved:string,refs:MapReferences){
 if(saved&&refs.centroids[saved])return saved
 const matches=refs.municipalities.filter(row=>fold(row.name)===fold(city)&&(!uf||row.uf===uf))
 return matches.length===1?matches[0].id:''
}

export async function locateProjects(projects:SharedProject[],leads:Lead[],refs:MapReferences,geocode:Geocoder){
 const places=new Map<string,MapPlace>(),unplaced:Unplaced[]=[]
 for(const project of projects){
  const lead=leads.find(row=>row.id===project.lead_id)
  if(!lead){unplaced.push({project,reason:'Estabelecimento fora do seu acesso ou removido'});continue}
  const profile=(lead.commercial??{}) as Record<string,unknown>
  const country=text(profile.country)||'BR',city=text(lead.city),uf=text(profile.uf),region=text(profile.address_region)
  if(!city){unplaced.push({project,reason:'Cidade do estabelecimento não informada'});continue}
  let point:Point|undefined,label:string
  if(country==='BR'){
   const id=brazilianMunicipality(city,uf,text(profile.municipality_id),refs)
   const municipality=refs.municipalities.find(row=>row.id===id)
   point=id?refs.centroids[id]:undefined
   label=municipality?municipality.name+' · '+municipality.uf:[city,uf].filter(Boolean).join(' · ')
   if(!point){unplaced.push({project,reason:'Município não identificado na referência do IBGE'});continue}
  }else{
   label=[city,region,countryName(country)].filter(Boolean).join(' · ')
   point=await geocode({country,city,region}).catch(()=>undefined)
   if(!point){unplaced.push({project,reason:country==='AR'?'Localidade não encontrada no Georef':'Mapa ainda sem coordenadas para '+countryName(country)});continue}
  }
  const key=fold(label)
  const place=places.get(key)
  if(place)place.projects.push(project)
  else places.set(key,{key,label,point,projects:[project]})
 }
 return {places:[...places.values()].sort((a,b)=>b.projects.length-a.projects.length||a.label.localeCompare(b.label,'pt-BR')),unplaced}
}

// Equirectangular view fitted to the pins. x = longitude × cos(mean latitude), y = −latitude.
export function frame(points:Point[],aspect=16/10){
 const lngs=points.length?points.map(p=>p[0]):[-75,-34],lats=points.length?points.map(p=>p[1]):[-35,5]
 const minLat=Math.min(...lats),maxLat=Math.max(...lats),minLng=Math.min(...lngs),maxLng=Math.max(...lngs)
 const scale=Math.cos((minLat+maxLat)/2*Math.PI/180)
 // Pins rise about 1.4 pin heights above their point (head and count badge), so the top gets that extra room.
 const pinRatio=0.085,rise=1.4*pinRatio
 let width=Math.max((maxLng-minLng)*scale*1.3,6),height=Math.max((maxLat-minLat)*1.3,6)/(1-rise)
 if(width/height<aspect)width=height*aspect;else height=width/aspect
 const pin=height*pinRatio,x=(minLng+maxLng)/2*scale-width/2,y=-(minLat+maxLat)/2-(height+rise*height)/2
 return {scale,viewBox:[x,y,width,height] as const,pin}
}
