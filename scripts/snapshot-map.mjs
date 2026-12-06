// Generates the static references used by the projects map on the Dashboard.
// The portal never calls these sources at runtime; review the diff before committing a new snapshot.
import fs from 'node:fs'
import {createHash} from 'node:crypto'

const sources={
 centroids:'https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR/metadados?intrarregiao=municipio',
 states:'https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR?intrarregiao=UF&formato=application/vnd.geo+json&qualidade=minima',
 countries:'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json',
}
async function load(url){const response=await fetch(url);if(!response.ok)throw Error('Fonte indisponível; snapshot existente preservado: '+url);return response.json()}
const round=value=>Math.round(value*100)/100

// Map coordinates: x = longitude, y = -latitude. The component applies the horizontal scale.
function path(rings){
 return rings.map(ring=>{
  // Rings that cross the antimeridian are shifted east so they never draw a line across the map.
  const crosses=ring.some(([lng],i)=>i>0&&Math.abs(lng-ring[i-1][0])>180)
  const points=ring.map(([lng,lat])=>[round(crosses&&lng<0?lng+360:lng),round(-lat)])
  const kept=points.filter((point,i)=>i===0||point[0]!==points[i-1][0]||point[1]!==points[i-1][1])
  return kept.length<3?'':'M'+kept.map(point=>point.join(' ')).join('L')+'Z'
 }).join('')
}

function topology(topo){
 const [sx,sy]=topo.transform.scale,[tx,ty]=topo.transform.translate
 const arcs=topo.arcs.map(arc=>{let x=0,y=0;return arc.map(([dx,dy])=>{x+=dx;y+=dy;return [x*sx+tx,y*sy+ty]})})
 const ring=indexes=>indexes.flatMap((index,i)=>{const points=index<0?[...arcs[~index]].reverse():arcs[index];return i?points.slice(1):points})
 return topo.objects.countries.geometries.flatMap(geometry=>{
  const polygons=geometry.type==='Polygon'?[geometry.arcs]:geometry.type==='MultiPolygon'?geometry.arcs:[]
  const d=polygons.map(polygon=>path(polygon.map(ring))).join('')
  return d?[{id:String(geometry.id??''),d}]:[]
 })
}

const [centroidRows,states,countries]=await Promise.all([load(sources.centroids),load(sources.states),load(sources.countries)])

const centroids=Object.fromEntries(centroidRows.map(row=>[String(row.id),[round(row.centroide.longitude),round(row.centroide.latitude)]]).sort(([a],[b])=>a.localeCompare(b)))
const municipalities=JSON.parse(fs.readFileSync('public/referencias/municipios-ibge.json','utf8'))
const missing=municipalities.filter(row=>!centroids[row.id])
if(Object.keys(centroids).length<5500||missing.length>2)throw Error('Centroides incompletos: '+missing.map(row=>row.id).join(', '))

const statePaths=states.features.map(feature=>{
 const polygons=feature.geometry.type==='Polygon'?[feature.geometry.coordinates]:feature.geometry.coordinates
 return polygons.map(path).join('')
})
const base={countries:topology(countries),states:statePaths}
if(base.countries.length<150||statePaths.length!==27)throw Error('Contornos incompletos')

const write=(name,payload,usage,extra={})=>{
 const text=JSON.stringify(payload)
 fs.writeFileSync('public/referencias/'+name+'.json',text)
 fs.writeFileSync('public/referencias/'+name+'.meta.json',JSON.stringify({...extra,retrievedAt:new Date().toISOString(),sha256:createHash('sha256').update(text).digest('hex'),usage},null,2)+'\n')
 console.log(name+': '+(text.length/1024).toFixed(0)+' KiB')
}
write('municipios-centroides',centroids,'Centroide de cada município brasileiro pelo código IBGE; não contém dados de empresas.',{source:sources.centroids,count:Object.keys(centroids).length,missing:missing.map(row=>row.id)})
write('mapa-base',base,'Contornos de países (Natural Earth 1:110m, domínio público, via world-atlas ISC) e das UFs (IBGE, qualidade mínima) para o mapa do Dashboard.',{sources:[sources.countries,sources.states]})
