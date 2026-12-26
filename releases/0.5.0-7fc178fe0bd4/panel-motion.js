// Animate a glass silhouette, never a copy of a form or the live piano.
// Closing still releases focus, input and the native top layer immediately.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const active = new Map()
const opened = new Map()
const motion = {
  open:300, large:380, close:190,
  widen:'cubic-bezier(.28,0,.54,1)', lift:'cubic-bezier(.2,.68,.24,1)',
  retract:'cubic-bezier(.4,0,.7,.45)',
}
const controls = {
  pianistPanel:'#pianistOpen', setup:'#settings', peerBox:'#peer', score:'#sheet',
  cloud:'#account', feedbackDialog:'.feedbackOpen', lessonDialog:'#lessons',
  exampleMenu:'#examples', workshop:'#workshop > summary', auth:'#login',
}
const selector = 'aside,#pianistPanel,#score,#setup,#peerBox,.inlineChoice,#workshop,#exampleMenu'
const clamp = (n,max) => Math.max(0,Math.min(n,max))

// Capture before a toggle hides its own button (Pianist, mobile drawer).
let source
document.addEventListener('click',event=>{
  const button=event.target.closest('button,summary')
  if(!button || reduced.matches || button.closest('#board'))return
  const rect=button.getBoundingClientRect()
  source=rect.width ? rect : null
  requestAnimationFrame(()=>{source=null})
},true)

function origin(panel,box,fallback=source){
  const selector=controls[panel.id] || (panel.matches('aside') && '[data-panel="'+panel.id+'"]')
  const trigger=selector && document.querySelector(selector)?.getBoundingClientRect()
  const rect=trigger?.width ? trigger : fallback
  if(rect)return rect
  return new DOMRect(box.left+box.width/2-50,box.bottom-36,100,36)
}

function stop(panel){
  const current=active.get(panel)
  if(!current)return
  active.delete(panel)
  current.reveal?.cancel()
  current.grip?.cancel()
  current.shell.cancel()
  current.glass.remove()
}
reduced.addEventListener('change',()=>{
  active.forEach((_,panel)=>stop(panel))
  opened.forEach((_,panel)=>remember(panel))
})

function measure(panel){
  const box=panel.getBoundingClientRect()
  // Long setup forms and workshops can extend outside the iframe scrollport.
  const clip=panel.closest('#scroll')
  if(!clip || getComputedStyle(clip).overflowY==='visible')return box
  const port=clip.getBoundingClientRect()
  const top=Math.max(box.top,port.top)
  return new DOMRect(box.left,top,box.width,Math.max(0,Math.min(box.bottom,port.bottom)-top))
}
// A hidden panel no longer has a box. Keep the last layout, never a frame
// of the reveal's translate animation. Pure position changes do not fire RO.
function remember(panel){
  const state=opened.get(panel)
  if(!state || active.has(panel))return
  const box=measure(panel)
  if(box.width && box.height)state.box=box
}
const sizes=new ResizeObserver(entries=>{
  for(const {target} of entries)remember(target)
})
window.addEventListener('resize',()=>opened.forEach((_,panel)=>{
  stop(panel)
  remember(panel)
}))
document.getElementById('scroll')?.addEventListener('scroll',()=>{
  opened.forEach((_,panel)=>remember(panel))
})
document.getElementById('pianistPanel')?.addEventListener('pianist-close',event=>remember(event.target))

function createGlass(box,opening){
  const glass=document.createElement('div')
  glass.setAttribute('aria-hidden','true')
  glass.className='panelGlass'
  Object.assign(glass.style,{
    position:'fixed',left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px',
    zIndex:60,pointerEvents:opening?'none':'auto',transformOrigin:'0 0',boxSizing:'border-box',
    background:'linear-gradient(135deg,#b4eaff3b,#38658c30 42%,#6fe4d229),#10233bcc',
    backdropFilter:'blur(14px)',border:'1px solid #bfefff9c',
    boxShadow:'inset 0 2px 6px #d4faff55,inset 0 -3px 14px #76beff35,0 10px 34px #020a1973',
  })
  // Only the shrinking silhouette intercepts presses, not the rest of the keyboard.
  if(!opening)glass.onpointerdown=event=>{
    event.preventDefault()
    event.stopPropagation()
  }
  document.body.append(glass)
  return glass
}

function animatePanel(panel,opening,box,from,interrupted){
  const {width:w,height:h}=box
  const sw=Math.min(w,Math.max(34,from.width)),sh=Math.min(h,Math.max(30,from.height))
  const dx=from.left+from.width/2-box.left-sw/2
  const dy=from.top+from.height/2-box.top-sh/2
  const x=clamp(dx,w-sw),y=clamp(dy,h-sh)
  // The mask and the glass share the same edge coordinates at every keyframe.
  const mask=(sx,sy,radius)=>({
    clipPath:'inset('+y*sy+'px '+(w-sw-x)*sx+'px '+(h-sh-y)*sy+'px '+x*sx+'px round '+radius+'px)',
    translate:(dx-x)*sx+'px '+(dy-y)*sy+'px',
  })
  const {widen,lift}=motion
  const glass=createGlass(box,opening)
  const compact={
    transform:'translate('+dx+'px,'+dy+'px) scale('+sw/w+','+sh/h+')',
    borderRadius:(sh*w/sw/2)+'px / '+h/2+'px',opacity:.86,
  }
  const full={transform:'translate(0,0) scale(1)',borderRadius:'18px',opacity:0}
  const duration=panel.matches('#pianistPanel,dialog')?motion.large:motion.open
  const shell=glass.animate(opening ? [
    {...compact,...interrupted,easing:widen},
    {offset:.28,transform:'translate('+dx*.36+'px,'+dy*.72+'px) scale('+(sw/w*.36+.64)+','+(sh/h*.72+.28)+')',
      borderRadius:'32px / 72px',opacity:.94,easing:lift},
    {offset:.78,transform:'translate(-1px,-2px) scale(1.006,1.009)',borderRadius:'21px',opacity:.34},
    full,
  ] : [
    {...full,...interrupted,opacity:.7,easing:motion.retract},
    {...compact,offset:.86},{...compact,opacity:0},
  ],{duration:opening?duration:motion.close})
  // Reveal from the nearest edge. Keep the panel's own centering transform intact.
  const reveal=opening ? panel.animate([
    {...mask(1,1,sh/2),opacity:0,filter:'blur(7px)',easing:widen},
    {...mask(.36,.72,22),offset:.28,opacity:.16,filter:'blur(5px)',easing:lift},
    {...mask(0,0,18),offset:.78,opacity:.95,filter:'blur(0px)'},
    {...mask(0,0,14),opacity:1,filter:'blur(0px)'},
  ],{duration}) : null
  const grip=opening && panel.id==='pianistPanel'
    ? document.getElementById('pianistGrip')?.animate([{opacity:0},{offset:.65,opacity:0},{opacity:1}],duration)
    : null
  active.set(panel,{glass,shell,reveal,grip})
  shell.onfinish=()=>{
    if(active.get(panel)?.shell!==shell)return
    stop(panel)
    if(opening)remember(panel)
  }
}

function morph(panel,opening){
  const state=opened.get(panel)
  if(opening===!!state)return
  const previous=active.get(panel)?.glass
  // A reversal starts at the visible shell, not at either endpoint.
  const style=previous && getComputedStyle(previous)
  const interrupted=style && {transform:style.transform,borderRadius:style.borderRadius}
  stop(panel)
  if(!opening){
    sizes.unobserve(panel)
    opened.delete(panel)
  }
  if(reduced.matches || document.hidden || !panel.animate)return
  const box=opening ? measure(panel) : state.box
  if(!box.width || !box.height)return
  const from=origin(panel,box,state?.from)
  if(opening){
    opened.set(panel,{box,from})
    sizes.observe(panel)
  }
  animatePanel(panel,opening,box,from,interrupted)
}

// Watch only panel state, not note labels or the streaming transcript.
const changes=new MutationObserver(records=>{
  for(const panel of new Set(records.map(record=>record.target))){
    morph(panel,panel.matches('details')?panel.open:!panel.hidden)
  }
})
function observe(panel){
  changes.observe(panel,{attributeFilter:[panel.matches('details')?'open':'hidden']})
}
for(const panel of document.querySelectorAll(selector))observe(panel)
document.addEventListener('DOMContentLoaded',()=>{
  const decision=document.getElementById('syncDecision')
  if(decision)observe(decision)
},{once:true})
document.addEventListener('beforetoggle',event=>{
  const panel=event.target
  if(!panel.matches('dialog,[popover]'))return
  const opening=event.newState==='open'
  if(!opening)remember(panel)
  requestAnimationFrame(()=>{
    const visible=panel.matches('dialog')?panel.open:panel.matches(':popover-open')
    if(!event.defaultPrevented && opening===visible)morph(panel,opening)
  })
},true)
