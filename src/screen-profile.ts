// Direct peer-to-peer media goes from the presenter's browser to each viewer at no cost, so it gets a readable
// profile. Only the paid relay (TURN) keeps the economic profile and its 5-minute credential.
export const directScreen={width:1920,height:1080,fps:15,bitrate:1500000} as const
export const relayScreen={width:1280,height:720,fps:5,bitrate:256000,seconds:300} as const
export const screenLimits={minutes:60,viewers:3,inviteMinutes:10} as const
export type ScreenRoute='direct'|'relay'
const profileOf=(route:ScreenRoute)=>route==='relay'?relayScreen:directScreen

export function screenCaptureSettings(track:MediaStreamTrack){
 const {width,height,frameRate}=track.getSettings()
 if(!width||!height||!frameRate||width>directScreen.width||height>directScreen.height||frameRate>directScreen.fps+.01)throw Error('screen-profile')
 return {width,height,fps:frameRate}
}
export async function constrainScreen(track:MediaStreamTrack){
 track.contentHint='detail'
 await track.applyConstraints({width:{max:directScreen.width},height:{max:directScreen.height},frameRate:{max:directScreen.fps}})
 return screenCaptureSettings(track)
}
export function screenSenderSettings(sender:RTCRtpSender,route:ScreenRoute){
 const limit=profileOf(route),encodings=sender.getParameters().encodings
 if(!encodings?.length||encodings.some(e=>!e.maxBitrate||e.maxBitrate>limit.bitrate||!e.maxFramerate||e.maxFramerate>limit.fps))throw Error('screen-profile')
 return {bitrate:Math.max(...encodings.map(e=>e.maxBitrate!)),fps:Math.max(...encodings.map(e=>e.maxFramerate!))}
}
// The relay also scales the shared capture down to 720p; the direct route sends it as captured.
export async function constrainScreenSender(sender:RTCRtpSender,route:ScreenRoute,captureHeight=0){
 const limit=profileOf(route),parameters=sender.getParameters()
 if(!parameters.encodings?.length)throw Error('screen-profile')
 for(const encoding of parameters.encodings){
  encoding.maxBitrate=limit.bitrate;encoding.maxFramerate=limit.fps
  encoding.scaleResolutionDownBy=route==='relay'&&captureHeight>relayScreen.height?captureHeight/relayScreen.height:1
 }
 parameters.degradationPreference='maintain-resolution'
 await sender.setParameters(parameters)
 return screenSenderSettings(sender,route)
}
// Reads which route ICE selected. Either end on a relay candidate means the media crosses TURN.
export async function screenRoute(peer:RTCPeerConnection):Promise<ScreenRoute|undefined>{
 const stats=await peer.getStats(),rows=[...stats.values()] as Record<string,unknown>[]
 const transport=rows.find(row=>row.type==='transport'&&row.selectedCandidatePairId)
 const pair=transport?stats.get(String(transport.selectedCandidatePairId)):rows.find(row=>row.type==='candidate-pair'&&row.nominated&&row.state==='succeeded')
 if(!pair)return undefined
 const local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId)
 if(!local||!remote)return undefined
 return local.candidateType==='relay'||remote.candidateType==='relay'?'relay':'direct'
}
