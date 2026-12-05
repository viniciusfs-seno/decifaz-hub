import {useLayoutEffect,useState} from 'react'

type Rect={left:number;top:number;right:number;bottom:number}
const margin=12,gap=14
const clamp=(value:number,min:number,max:number)=>Math.min(Math.max(value,min),max)

export function tourPlacement(target:Rect,width:number,height:number,panelWidth:number,panelHeight:number){
 const centeredX=clamp((target.left+target.right-panelWidth)/2,margin,width-panelWidth-margin)
 const centeredY=clamp((target.top+target.bottom-panelHeight)/2,margin,height-panelHeight-margin)
 const right=target.right+gap,left=target.left-gap-panelWidth,below=target.bottom+gap
 if(right+panelWidth<=width-margin)return {left:right,top:centeredY,maxHeight:height-margin*2}
 if(left>=margin)return {left,top:centeredY,maxHeight:height-margin*2}
 const belowRoom=height-margin-below,aboveRoom=target.top-gap-margin
 if(belowRoom>=panelHeight||belowRoom>=aboveRoom&&belowRoom>=230)return {left:centeredX,top:below,maxHeight:belowRoom}
 if(aboveRoom>=230)return {left:centeredX,top:target.top-gap-Math.min(panelHeight,aboveRoom),maxHeight:aboveRoom}
 return null
}

function visibleRect(element:HTMLElement,width:number,height:number):Rect|null{
 if(!element.getClientRects().length)return null
 const bounds=element.getBoundingClientRect()
 if(!bounds.width||!bounds.height)return null
 let {left,top,right,bottom}=bounds
 for(let parent=element.parentElement;parent;parent=parent.parentElement){
  const styles=getComputedStyle(parent),clip=parent.getBoundingClientRect()
  if(/auto|hidden|scroll|clip/.test(styles.overflowY)){top=Math.max(top,clip.top);bottom=Math.min(bottom,clip.bottom)}
  if(/auto|hidden|scroll|clip/.test(styles.overflowX)){left=Math.max(left,clip.left);right=Math.min(right,clip.right)}
 }
 left=Math.max(0,left);top=Math.max(0,top);right=Math.min(width,right);bottom=Math.min(height,bottom)
 if(right-left<bounds.width*.85||bottom-top<bounds.height*.85)return null
 return {left:Math.max(0,left-4),top:Math.max(0,top-4),right:Math.min(width,right+4),bottom:Math.min(height,bottom+4)}
}

export function useTourSpotlight(open:boolean,anchor:string,heading:React.RefObject<HTMLHeadingElement|null>){
 const [cutout,setCutout]=useState<Rect|null>(null)
 useLayoutEffect(()=>{
  if(!open){setCutout(null);return}
  const dialog=heading.current?.closest('dialog')
  if(!dialog)return
  const sidebar=document.querySelector('#navegacao-portal'),nav=sidebar?.querySelector('nav')
  const target=document.querySelector<HTMLElement>(`[data-tour-anchor="${anchor}"]`)
  const details=target?.closest('details'),wasOpen=details?.open,scrollTop=nav?.scrollTop
  let frame=0,prepared=false
  function update(){
   if(!dialog?.open)return
   const width=document.documentElement.clientWidth,height=window.innerHeight
   const menu=document.querySelector<HTMLElement>('[data-tour-anchor="mobile-menu"]')
   const mobile=!!menu?.getClientRects().length
   if(!prepared&&target&&nav?.contains(target)){
    if(details)details.open=true
    const item=target.getBoundingClientRect(),area=nav.getBoundingClientRect()
    if(mobile||item.top<area.top||item.bottom>area.bottom)nav.scrollTop+=item.top-area.top-8
   }
   prepared=true
   const rect=target?visibleRect(target,width,height):null
   const panelWidth=dialog.offsetWidth
   const panelHeight=Math.min(height-margin*2,dialog.scrollHeight)
   const placement=rect&&tourPlacement(rect,width,height,panelWidth,panelHeight)
   if(placement){
    dialog.style.setProperty('--tour-left',`${placement.left}px`)
    dialog.style.setProperty('--tour-top',`${placement.top}px`)
    dialog.style.setProperty('--tour-height',`${placement.maxHeight}px`)
    dialog.dataset.tourPositioned='true'
   }else delete dialog.dataset.tourPositioned
   setCutout(placement?rect:null)
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(update)}
  const opened=new MutationObserver(schedule)
  opened.observe(dialog,{attributes:true,attributeFilter:['open']})
  const resized=new ResizeObserver(schedule)
  resized.observe(dialog)
  if(target)resized.observe(target)
  schedule();window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,true)
  return()=>{
   opened.disconnect();resized.disconnect();cancelAnimationFrame(frame)
   window.removeEventListener('resize',schedule);window.removeEventListener('scroll',schedule,true)
   if(details&&wasOpen!==undefined)details.open=wasOpen
   if(nav&&scrollTop!==undefined)nav.scrollTop=scrollTop
   delete dialog.dataset.tourPositioned
  }
 },[open,anchor,heading])
 return cutout
}
