import {countryName} from './address-lookup.ts'
import type {Lead} from './domain.ts'
import type {SharedProject} from './pilot-projects.tsx'

// [longitude, latitude]
export type Point=[number,number]
export type Municipality={id:string;name:string;uf:string}
export type MapReferences={centroids:Record<string,Point>;municipalities:Municipality[]}
export type Geocoder=(query:{country:string;city:string;region:string})=>Promise<Point|undefined>
export type MapPlace={key:string;label:string;country:string;point:Point;projects:SharedProject[]}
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
 // Lookups start together and once per locality, so an unreachable geocoder costs one timeout, not one per project.
 const lookups=new Map<string,Promise<Point|undefined>>()
 const located=projects.map((project):{project:SharedProject;reason?:string;country?:string;label?:string;point?:Point;lookup?:Promise<Point|undefined>}=>{
  const lead=leads.find(row=>row.id===project.lead_id)
  if(!lead)return {project,reason:'Estabelecimento fora do seu acesso ou removido'}
  const profile=(lead.commercial??{}) as Record<string,unknown>
  const country=text(profile.country)||'BR',city=text(lead.city),uf=text(profile.uf),region=text(profile.address_region)
  if(!city)return {project,reason:'Cidade do estabelecimento não informada'}
  if(country==='BR'){
   const id=brazilianMunicipality(city,uf,text(profile.municipality_id),refs)
   const municipality=refs.municipalities.find(row=>row.id===id)
   const label=municipality?municipality.name+' · '+municipality.uf:[city,uf].filter(Boolean).join(' · ')
   const point=id?refs.centroids[id]:undefined
   return point?{project,country,label,point}:{project,reason:'Município não identificado na referência do IBGE'}
  }
  const label=[city,region,countryName(country)].filter(Boolean).join(' · '),key=fold(label)
  if(!lookups.has(key))lookups.set(key,geocode({country,city,region}).catch(()=>undefined))
  return {project,country,label,lookup:lookups.get(key)!,reason:country==='AR'?'Localidade não encontrada no Georef':'Mapa ainda sem coordenadas para '+countryName(country)}
 })
 for(const row of located){
  const point=row.point??await row.lookup
  if(!point||!row.label||!row.country){unplaced.push({project:row.project,reason:row.reason??''});continue}
  const key=fold(row.label)
  const place=places.get(key)
  if(place)place.projects.push(row.project)
  else places.set(key,{key,label:row.label,country:row.country,point,projects:[row.project]})
 }
 return {places:[...places.values()].sort((a,b)=>b.projects.length-a.projects.length||a.label.localeCompare(b.label,'pt-BR')),unplaced}
}

// Equirectangular map: x = longitude × scale (cos of the view's mean latitude), y = −latitude.
export type Bounds={minLng:number;maxLng:number;minLat:number;maxLat:number}
export type ViewBox=readonly [number,number,number,number]
// The pin is drawn this fraction of the view height, so it keeps its size on screen at any zoom.
export const pinRatio=0.085
// Pins rise about 1.4 pin heights above their point (head and count badge), so the top gets that extra room.
const rise=1.4*pinRatio
export const world:Bounds={minLng:-170,maxLng:190,minLat:-56,maxLat:80}
export const scaleFor=(b:Bounds)=>Math.cos((b.minLat+b.maxLat)/2*Math.PI/180)
export function boundsOf(points:Point[]):Bounds{
 const lngs=points.map(p=>p[0]),lats=points.map(p=>p[1])
 return {minLng:Math.min(...lngs),maxLng:Math.max(...lngs),minLat:Math.min(...lats),maxLat:Math.max(...lats)}
}
export const merge=(a:Bounds,b:Bounds):Bounds=>({minLng:Math.min(a.minLng,b.minLng),maxLng:Math.max(a.maxLng,b.maxLng),minLat:Math.min(a.minLat,b.minLat),maxLat:Math.max(a.maxLat,b.maxLat)})

export function fit(b:Bounds,scale:number,aspect=16/10,{pad=1.3,minSpan=6}={}):ViewBox{
 let width=Math.max((b.maxLng-b.minLng)*scale*pad,minSpan),height=Math.max((b.maxLat-b.minLat)*pad,minSpan)/(1-rise)
 if(width/height<aspect)width=height*aspect;else height=width/aspect
 return [(b.minLng+b.maxLng)/2*scale-width/2,-(b.minLat+b.maxLat)/2-(height+rise*height)/2,width,height]
}

export function frame(points:Point[],aspect=16/10){
 const bounds=points.length?boundsOf(points):{minLng:-75,maxLng:-34,minLat:-35,maxLat:5},scale=scaleFor(bounds),viewBox=fit(bounds,scale,aspect)
 return {scale,viewBox,pin:viewBox[3]*pinRatio}
}

// Outline paths are "Mx yLx y…Z" rings in longitude and −latitude.
export const rings=(d:string):Point[][]=>d.split('M').filter(Boolean).map(ring=>ring.replace('Z','').split('L').map(pair=>{const [x,y]=pair.trim().split(' ').map(Number);return [x,-y] as Point}))
function inside([x,y]:Point,ring:Point[]){
 let hit=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [xi,yi]=ring[i],[xj,yj]=ring[j];if(yi>y!==yj>y&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit}
 return hit
}
// A country view covers the landmasses holding its pins (overseas territories stay out) plus the pins themselves,
// which may fall just outside the coarse coastline.
export function landBounds(outlines:Point[][],points:Point[]):Bounds{
 return outlines.filter(ring=>points.some(point=>inside(point,ring))).map(boundsOf).reduce(merge,boundsOf(points))
}

export type Cluster={key:string;point:Point;places:MapPlace[]}
// Greedy grouping in projected units: a place joins the first group whose centre is closer than `radius`.
export function cluster(places:MapPlace[],scale:number,radius:number):Cluster[]{
 const groups:{x:number;y:number;places:MapPlace[]}[]=[]
 for(const place of [...places].sort((a,b)=>b.projects.length-a.projects.length||a.key.localeCompare(b.key))){
  const x=place.point[0]*scale,y=-place.point[1],group=groups.find(row=>Math.hypot(row.x-x,row.y-y)<radius)
  if(!group){groups.push({x,y,places:[place]});continue}
  const n=group.places.push(place);group.x+=(x-group.x)/n;group.y+=(y-group.y)/n
 }
 return groups.map(group=>({key:group.places.map(place=>place.key).sort().join('+'),point:[group.x/scale,-group.y] as Point,places:group.places}))
}
