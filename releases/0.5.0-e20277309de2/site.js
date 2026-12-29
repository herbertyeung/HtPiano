import {canUsePianist} from './member.js'

const button=document.getElementById('pianistOpen')
const panel=document.getElementById('pianistPanel')
const piano=document.getElementById('piano')
const grip=document.getElementById('pianistGrip')
const desktop=matchMedia('(min-width:820px) and (min-height:551px)')
const layoutKey='htpiano.pianist.layout.v1'
let preferFloat=true,floating=false,width,height,drag
try {
  const data=JSON.parse(localStorage.getItem(layoutKey))
  preferFloat=data?.floating!==false
  if(Number.isFinite(data?.width))width=data.width
  if(Number.isFinite(data?.height) && data.height>=240)height=data.height
} catch { /* Layout preferences are optional. */ }
function saveLayout(){
  try {localStorage.setItem(layoutKey,JSON.stringify({floating:preferFloat,width,height}))} catch {}
}
function sizes(){
  const style=document.body.style
  style.setProperty('--dock-width',width?width+'px':'')
  style.setProperty('--float-height',height?height+'px':'')
}
function layout(){
  const canFloat=desktop.matches && !document.body.classList.contains('touch') && document.getElementById('score').hidden
  floating=preferFloat && canFloat
  panel.classList.toggle('floating',floating)
  const cn=document.documentElement.lang.startsWith('zh')
  const mode=panel.contentDocument?.getElementById('panelMode')
  if(mode){
    mode.hidden=!canFloat
    mode.textContent=floating?(cn?'固定':'Dock'):(cn?'悬浮':'Float')
    mode.title=floating?(cn?'固定在右侧':'Dock on the right'):(cn?'悬浮在琴键上方':'Float above the keys')
    mode.onclick=()=>{preferFloat=!preferFloat;layout();saveLayout()}
  }
  grip.setAttribute('aria-orientation',floating?'horizontal':'vertical')
  grip.title=floating?(cn?'上下拖动调整高度':'Drag to resize height'):(cn?'左右拖动调整宽度':'Drag to resize width')
  grip.setAttribute('aria-label',grip.title)
}
function resize(value){
  if(floating)height=Math.max(240,Math.round(value))
  else width=Math.max(340,Math.min(Math.round(value),660,Math.floor(innerWidth*.42)))
  sizes()
  // Dragging to the limit restores automatic sizing when the window grows.
  if(floating && panel.offsetHeight<height){
    height=undefined
    sizes()
  }
}
grip.onpointerdown=e=>{
  if(e.button!==0 || drag)return
  e.preventDefault()
  grip.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,w:panel.offsetWidth,h:panel.offsetHeight}
}
grip.onpointermove=e=>{
  if(drag?.id===e.pointerId)resize(floating?drag.h+e.clientY-drag.y:drag.w+drag.x-e.clientX)
}
grip.onlostpointercapture=()=>{drag=undefined;saveLayout()}
grip.ondblclick=()=>{
  if(floating)height=undefined
  else width=undefined
  sizes()
  saveLayout()
}
grip.onkeydown=e=>{
  const step=floating?{ArrowUp:-16,ArrowDown:16}:{ArrowLeft:16,ArrowRight:-16}
  if(!step[e.key])return
  e.preventDefault()
  resize((floating?panel.offsetHeight:panel.offsetWidth)+step[e.key])
  saveLayout()
}
new ResizeObserver(()=>{
  if(!grip.offsetWidth)return
  const size=floating?panel.offsetHeight:panel.offsetWidth
  const total=floating?innerHeight:innerWidth
  grip.setAttribute('aria-valuenow',String(Math.round(100*size/total)))
  grip.setAttribute('aria-valuetext',size+' px')
}).observe(panel)
sizes()
layout()
desktop.addEventListener('change',layout)
panel.addEventListener('sheet-change',layout)
new MutationObserver(layout).observe(document.documentElement,{attributeFilter:['lang']})
let touch=document.body.classList.contains('touch')
new MutationObserver(()=>{
  const next=document.body.classList.contains('touch')
  if(touch!==next){touch=next;layout()}
}).observe(document.body,{attributeFilter:['class']})
panel.addEventListener('load',layout)
piano.tabIndex=-1
function returnToPiano(event) {
  if (event.target===grip || event.button!==0 || document.activeElement!==panel) return
  if (!event.target.closest('#board') &&
      event.target.closest('input,textarea,select,button,a,label,summary,[contenteditable],[role="button"]')) return
  piano.focus({preventScroll:true})
}
// The piano cancels pointerdown for key capture and glissandos. Restore
// keyboard ownership before that handler, without forwarding typed keys.
document.addEventListener('pointerdown',returnToPiano,true)
panel.addEventListener('load',()=>{
  const doc=panel.contentDocument
  doc?.addEventListener('click',event=>{
    if (event.detail && doc.getSelection()?.isCollapsed) returnToPiano(event)
  })
})
function toggle(open) {
  if (open && !canUsePianist(panel))return
  if (open && !panel.hasAttribute('src')) panel.src=new URL('./pianist.html',import.meta.url).href
  panel.hidden=!open
  button.setAttribute('aria-expanded',String(open))
  if (open) {
    panel.dispatchEvent(new Event('pianist-expand'))
    // Focusing the iframe blurs the live piano and releases the sustain pedal.
    if(!document.body.classList.contains('touch'))panel.focus()
  }
  else button.focus({preventScroll:true})
}
let pendingView
function request(view='',detail){
  pendingView=view?{view,detail}:undefined
  toggle(true)
  showRequestedView()
}
function showRequestedView(){
  if(!canUsePianist(panel)||!pendingView||panel.contentDocument?.body?.hidden||
     !panel.contentDocument?.getElementById('setup'))return
  const {view,detail}=pendingView
  pendingView=undefined
  panel.dispatchEvent(new CustomEvent(view,{detail}))
}
button.onclick=()=>panel.hidden || panel.classList.contains('mini')?request():toggle(false)
panel.addEventListener('pianist-close',()=>toggle(false))
panel.addEventListener('pianist-ready',showRequestedView)
panel.addEventListener('pianist-authorized',()=>request('open-ai-settings'))
let member=!!panel.pianistMember
panel.addEventListener('pianist-access',()=>{
  const signedOut=member && !panel.pianistMember
  member=!!panel.pianistMember
  if(!signedOut)return
  pendingView=undefined
  if(!panel.hidden)toggle(false)
})
panel.addEventListener('pianist-settings',()=>request('open-ai-settings'))
panel.addEventListener('pianist-workshop',()=>request('open-workshop'))
panel.addEventListener('acoustic-draft',({detail})=>{
  if (typeof detail==='string' && detail.length<=2000 && canUsePianist(panel))
    request('open-acoustic-draft',detail)
})
panel.addEventListener('acoustic-owner-change',()=>{
  if (pendingView?.view==='open-acoustic-draft') pendingView=undefined
})
if (location.hash==='#pianist') request()
import('./coach.js').catch(()=>console.warn('Practice coach unavailable. Native lessons are still available.'))
