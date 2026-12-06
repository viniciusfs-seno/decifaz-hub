import test from 'node:test'
import assert from 'node:assert/strict'
import {constrainScreen,constrainScreenSender,screenCaptureSettings,screenRoute,screenSenderSettings} from '../src/screen-profile.ts'

const sender=()=>{let parameters={encodings:[{}]};return {getParameters:()=>parameters,setParameters:async p=>{parameters=p}}}

test('Captura recusa controles ausentes, recusados ou acima de 1080p e 15 FPS',async()=>{
 for(const settings of [{},{width:2560,height:1440,frameRate:15},{width:1920,height:1080,frameRate:30}])assert.throws(()=>screenCaptureSettings({getSettings:()=>settings}))
 assert.deepEqual(screenCaptureSettings({getSettings:()=>({width:1920,height:1080,frameRate:15})}),{width:1920,height:1080,fps:15})
 await assert.rejects(constrainScreen({applyConstraints:async()=>{throw Error('refused')}}))
})

test('Rota direta libera 1,5 Mbit/s e 15 FPS; retransmissão volta ao perfil econômico em 720p',async()=>{
 const direct=sender();assert.deepEqual(await constrainScreenSender(direct,'direct',1080),{bitrate:1500000,fps:15});assert.equal(direct.getParameters().encodings[0].scaleResolutionDownBy,1)
 const relay=sender();assert.deepEqual(await constrainScreenSender(relay,'relay',1080),{bitrate:256000,fps:5});assert.equal(relay.getParameters().encodings[0].scaleResolutionDownBy,1.5)
 // A direct-profile sender is over the relay limit.
 assert.throws(()=>screenSenderSettings(direct,'relay'))
 for(const encodings of [[],[{}],[{maxBitrate:2000000,maxFramerate:15}],[{maxBitrate:1500000,maxFramerate:30}]])assert.throws(()=>screenSenderSettings({getParameters:()=>({encodings})},'direct'))
 await assert.rejects(constrainScreenSender({getParameters:()=>({encodings:[{}]}),setParameters:async()=>{throw Error('refused')}},'direct'))
 await assert.rejects(constrainScreenSender({getParameters:()=>({encodings:[{}]}),setParameters:async()=>{}},'direct'),'navegador que ignora os controles')
})

test('Rota é retransmissão quando qualquer ponta do par escolhido usa relay',async()=>{
 const peer=types=>({getStats:async()=>new Map([['t',{type:'transport',selectedCandidatePairId:'p'}],['p',{type:'candidate-pair',localCandidateId:'l',remoteCandidateId:'r'}],['l',{candidateType:types[0]}],['r',{candidateType:types[1]}]])})
 assert.equal(await screenRoute(peer(['host','srflx'])),'direct')
 assert.equal(await screenRoute(peer(['srflx','relay'])),'relay')
 assert.equal(await screenRoute({getStats:async()=>new Map()}),undefined)
})
