import test from 'node:test'
import assert from 'node:assert/strict'
import {brazilianMunicipality,frame,locateProjects} from '../src/project-locations.ts'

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
 assert.deepEqual(places.map(place=>[place.label,place.projects.length]),[['Fortaleza · CE',2],['Rosario · Santa Fe · Argentina',1]])
 assert.deepEqual(asked.map(query=>query.country),['AR','PT'])
 assert.ok(asked.every(query=>!('name' in query)),'o nome da empresa não vai ao geocodificador')
 assert.deepEqual(unplaced.map(row=>row.project.proposal_id),[4,5,6])
})

test('O enquadramento cobre todos os pinos e mantém proporção e área mínima',()=>{
 const view=frame([[-38.53,-3.79],[-60.64,-32.95]])
 const [x,y,width,height]=view.viewBox
 assert.ok(Math.abs(width/height-1.6)<1e-9)
 for(const [lng,lat] of [[-38.53,-3.79],[-60.64,-32.95]]){const px=lng*view.scale,py=-lat;assert.ok(px>x&&px<x+width&&py-1.4*view.pin>y&&py<y+height)}
 const single=frame([[-38.53,-3.79]])
 assert.ok(single.viewBox[3]>=6)
})
