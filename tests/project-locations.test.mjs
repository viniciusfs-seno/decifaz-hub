import test from 'node:test'
import assert from 'node:assert/strict'
import {brazilianMunicipality,cluster,fit,frame,landBounds,locateProjects,rings,scaleFor,world} from '../src/project-locations.ts'

const refs={centroids:{'2304400':[-38.53,-3.79],'3550308':[-46.57,-23.57],'2111300':[-44.3,-2.53]},municipalities:[{id:'2304400',name:'Fortaleza',uf:'CE'},{id:'3550308',name:'São Paulo',uf:'SP'},{id:'2111300',name:'São Luís',uf:'MA'}]}
const project=(id,lead)=>({proposal_id:id,lead_id:lead,owner:'',due_on:null,delivery:null,status:'Em andamento',deliverables:'',approved:{title:'Projeto '+id}})
const lead=(id,city,commercial)=>({id,name:'Empresa fictícia '+id,city,commercial})

test('Município brasileiro usa o código IBGE salvo ou um nome único na UF',()=>{
 assert.equal(brazilianMunicipality('Fortaleza','CE','2304400',refs),'2304400')
 assert.equal(brazilianMunicipality('sao paulo','','',refs),'3550308')
 assert.equal(brazilianMunicipality('Fortaleza','SP','',refs),'')
})

test('Projetos na mesma cidade viram um pino; os demais explicam por que ficaram fora do mapa',async()=>{
 const asked=[]
 const geocode=async query=>{asked.push(query);return query.country==='AR'?[-60.64,-32.95]:undefined}
 const leads=[lead('a','Fortaleza',{uf:'CE',municipality_id:'2304400'}),lead('b','fortaleza',{}),lead('c','Rosario',{country:'AR',address_region:'Santa Fe'}),lead('d','Lisboa',{country:'PT'}),lead('e','',{})]
 const {places,unplaced}=await locateProjects([project(1,'a'),project(2,'b'),project(3,'c'),project(4,'d'),project(5,'e'),project(6,'x')],leads,refs,geocode)
 assert.deepEqual(places.map(place=>[place.label,place.country,place.projects.length]),[['Fortaleza · CE','BR',2],['Rosario · Santa Fe · Argentina','AR',1]])
 assert.deepEqual(asked.map(query=>query.country),['AR','PT'])
 assert.ok(asked.every(query=>!('name' in query)),'o nome da empresa não vai ao geocodificador')
 assert.deepEqual(unplaced.map(row=>row.project.proposal_id),[4,5,6])
})

test('Localidades repetidas são consultadas uma vez e as consultas correm juntas',async()=>{
 let calls=0,open=0,peak=0
 const geocode=async()=>{calls++;open++;peak=Math.max(peak,open);await new Promise(r=>setTimeout(r,20));open--;return undefined}
 const leads=[lead('a','Rosario',{country:'AR',address_region:'Santa Fe'}),lead('b','rosario',{country:'AR',address_region:'Santa Fe'}),lead('c','Córdoba',{country:'AR',address_region:'Córdoba'}),lead('d','Fortaleza',{uf:'CE'})]
 const {places,unplaced}=await locateProjects([project(1,'a'),project(2,'b'),project(3,'c'),project(4,'d')],leads,refs,geocode)
 assert.equal(calls,2);assert.equal(peak,2)
 assert.deepEqual(places.map(place=>place.label),['Fortaleza · CE'],'o Brasil aparece mesmo com o geocodificador fora do ar')
 assert.deepEqual(unplaced.map(row=>[row.project.proposal_id,row.reason]),[[1,'Localidade não encontrada no Georef'],[2,'Localidade não encontrada no Georef'],[3,'Localidade não encontrada no Georef']])
})

test('O enquadramento cobre todos os pinos e mantém proporção e área mínima',()=>{
 const view=frame([[-38.53,-3.79],[-60.64,-32.95]])
 const [x,y,width,height]=view.viewBox
 assert.ok(Math.abs(width/height-1.6)<1e-9)
 for(const [lng,lat] of [[-38.53,-3.79],[-60.64,-32.95]]){const px=lng*view.scale,py=-lat;assert.ok(px>x&&px<x+width&&py-1.4*view.pin>y&&py<y+height)}
 const single=frame([[-38.53,-3.79]])
 assert.ok(single.viewBox[3]>=6)
})

const place=(key,point,count=1)=>({key,label:key,country:'BR',point,projects:Array.from({length:count},(_,i)=>project(key+i,'a'))})

test('Pinos próximos na tela se juntam e se separam ao aproximar',()=>{
 const places=[place('Fortaleza',[-38.53,-3.79],2),place('Caucaia',[-38.81,-3.78]),place('São Paulo',[-46.57,-23.57])]
 const far=cluster(places,1,3)
 assert.deepEqual(far.map(group=>group.places.map(row=>row.key)),[['Fortaleza','Caucaia'],['São Paulo']])
 assert.ok(far[0].point[0]<-38.53&&far[0].point[0]>-38.81,'o grupo fica entre os locais')
 assert.equal(cluster(places,1,0.1).length,3)
})

test('A visão de um país cobre o território que contém os pinos, sem ilhas distantes',()=>{
 const mainland='M-10 -10L10 -10L10 10L-10 10Z',island='M40 -2L42 -2L42 2L40 2Z',neighbour='M10 -10L30 -10L30 10L10 10Z'
 const outlines=[...rings(mainland+island),...rings(neighbour)]
 assert.deepEqual(landBounds(outlines,[[0,0]]),{minLng:-10,maxLng:10,minLat:-10,maxLat:10})
 assert.deepEqual(landBounds(outlines,[[50,50]]),{minLng:50,maxLng:50,minLat:50,maxLat:50},'fora de qualquer contorno, vale o próprio ponto')
})

test('A visão Mundo enquadra todo o mapa na proporção pedida',()=>{
 const scale=scaleFor(world),[x,y,width,height]=fit(world,scale,2,{pad:1,minSpan:0})
 assert.ok(Math.abs(width/height-2)<1e-9)
 assert.ok(x<=world.minLng*scale&&x+width>=world.maxLng*scale&&y<=-world.maxLat&&y+height>=-world.minLat)
})
