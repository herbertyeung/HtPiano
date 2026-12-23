import {connect,endpoint,run} from './agent-engine.js'
import {describe,pianoActions} from './site-actions.js'
import {library} from './catalog.js'

const el=id=>document.getElementById(id)
const guest=window===parent && document.body.hasAttribute('data-guest')
const host=guest?document:parent.document
const zh=()=>host.documentElement.lang.startsWith('zh')
const t=(cn,en)=>zh()?cn:en
const log=el('log'),setup=el('setup'),input=el('message'),dialog=el('review')
let engine, busy=false, lastFailure='', controller
const labels=[...document.querySelectorAll('[data-zh]')].map(n=>[n,n.textContent])
function translate() {
  document.documentElement.lang=zh()?'zh-CN':'en'
  for (const [node,en] of labels) node.textContent=t(node.dataset.zh,en)
  input.placeholder=t('问问 Pianist…','Ask Pianist…')
}
translate()
if (host!==document) new MutationObserver(translate).observe(host.documentElement,{attributes:true,attributeFilter:['lang']})

function show(line,kind='') {
  const node=document.createElement('div')
  node.className=kind
  node.textContent=line
  log.append(node)
  if (log.children.length>60) log.firstElementChild.remove()
  node.scrollIntoView({block:'nearest'})
}
function settings(open) {
  setup.hidden=!open
  el('intro').hidden=open || guest
  el('setupError').textContent=''
  if (open) { el('scroll').scrollTop=0; el('api').focus() }
}
function peerMode(open) {
  el('peerBox').hidden=!open
  el('peer').setAttribute('aria-expanded',String(open))
  if (open) el('peerURL').focus()
}
el('peer').onclick=()=>peerMode(el('peerBox').hidden)
el('settings').onclick=()=>settings(setup.hidden)
el('connect').onclick=()=>settings(true)
el('close').onclick=()=>window.frameElement?.dispatchEvent(new Event('pianist-close'))
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !dialog.open) {
    if (setup.hidden) el('close').click()
    else settings(false)
  }
})
el('forget').onclick=()=>{
  engine=undefined
  setup.reset()
  log.replaceChildren()
  el('provider').textContent='Otari · Qwen'
  el('connect').hidden=false
  settings(true)
}
el('router').oninput=()=>{el('api').value='';el('api').placeholder='API key'}
setup.onsubmit=async e=>{
  e.preventDefault()
  if (busy) return
  lock(true)
  try {
    engine=await connect(el('router').value.trim(),el('model').value.trim(),el('api').value.trim())
    el('api').value=''
    el('provider').textContent=new URL(engine.userRouter.baseUrl).host+' · '+engine.modelOverride
    el('connect').hidden=true
    log.replaceChildren()
    settings(false)
    input.focus()
  } catch(error) {
    el('setupError').textContent=error.message
  } finally { lock(false) }
}
function lock(value) {
  busy=value
  for(const node of document.querySelectorAll('header #settings, #setup button, #setup input, #send, #tracks button, #peer, #peerURL, #connect'))
    node.disabled=value
}
function ask(title,origin,details,signal,yes,payload='') {
  if (dialog.open || signal.aborted) return false
  el('proposal').textContent=title
  el('origin').textContent=origin
  el('details').textContent=details
  el('exact').hidden=!payload
  el('exact').open=false
  el('payload').textContent=payload
  el('yes').textContent=yes
  dialog.returnValue='no'
  return new Promise(resolve=>{
    const abort=()=>dialog.close('no')
    signal.addEventListener('abort',abort,{once:true})
    dialog.onclose=()=>{
      signal.removeEventListener('abort',abort)
      resolve(!signal.aborted && dialog.returnValue==='yes')
    }
    dialog.showModal()
  })
}
const attempted=new Set()
window.pianistReview=({name,args,requestId,signal})=>{
  const key=name+JSON.stringify(args)
  if (lastFailure || attempted.has(key) || !controller || controller.signal.aborted || window.frameElement?.hidden) return false
  attempted.add(key)
  const play=name==='play_track'
  return ask(describe(name,args,zh()),location.origin,play?
    t('将在当前钢琴上播放，使用原录音的音色。','Starts on this piano with the recorded instruments.'):'',
    AbortSignal.any([signal,controller.signal]),play?t('确认演奏','Play now'):t('确认','Confirm'),
    name+' '+JSON.stringify(args)+'\n'+requestId)
}
window.pianistReceipt=(name,result)=>{
  const line=zh()?{play_track:'演奏',pause_playback:'暂停',resume_playback:'继续',stop_playback:'停止演奏',
    set_instrument:'切换音色',set_playback_speed:'调整速度',start_recording:'开始录制',stop_recording:'结束录制',
    summon_kunpeng:'召唤鲲鹏'}[name]:name.replaceAll('_',' ')
  if (result?.ok) show('✓ '+line+(result.publicTitle?' · '+result.publicTitle:'')+
    (result.muted?t(' · 已静音',' · muted'):''),'receipt')
  else {
    lastFailure=result?.reason==='Cancelled by visitor.'?t('已取消','Cancelled'):
      result?.reason || t('结果未知，请检查钢琴状态。','Outcome unknown. Check the piano before retrying.')
    show(line+' · '+lastFailure,'error')
  }
}
const player=guest?null:pianoActions(host,window.pianistReview,window.pianistReceipt)
async function task(work) {
  if (busy) return
  lock(true)
  lastFailure=''
  attempted.clear()
  controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),90000)
  el('status').textContent=t('处理中…','Working…')
  try { await work(controller.signal) }
  catch(err) {
    if (!lastFailure) show(controller.signal.aborted?t('请求超时，请检查钢琴状态。','Timeout. Check the piano.'):err.message,'error')
  } finally {
    clearTimeout(timer)
    controller=undefined
    el('status').textContent=''
    lock(false)
  }
}
const choices=new Map()
async function tracks() {
  for (const item of await library()) {
    const button=document.createElement('button'),duration=document.createElement('small')
    duration.textContent=Math.floor(item.seconds/60)+':'+String(item.seconds%60).padStart(2,'0')
    const title=document.createElement('span'),facts=document.createElement('small')
    const metadata=cn=>item.notesPerSecond+(cn?' 音符 / 秒':' notes/s')+(item.hasScore?(cn?' · 附曲谱':' · Sheet music'):'')
    facts.textContent=metadata(zh())
    facts.dataset.zh=metadata(true)
    labels.push([facts,metadata(false)])
    title.append(item.title,facts)
    button.append(title,duration)
    button.onclick=()=>task(signal=>player.write('play_track',{title:item.title},{signal,requestId:crypto.randomUUID()}))
    choices.set(item.title,button)
    el('tracks').append(button)
  }
}
if (guest) {
  el('intro').hidden=el('close').hidden=true
  el('peerURL').value=document.body.dataset.guest
  peerMode(true)
  settings(true)
} else tracks().catch(err=>show(err.message,'error'))

input.onkeydown=e=>{
  if (e.key==='Enter' && !e.isComposing && !e.shiftKey) {
    e.preventDefault()
    el('chat').requestSubmit()
  }
}
el('chat').onsubmit=e=>{
  e.preventDefault()
  const text=input.value.trim()
  if (!text || busy) return
  if (!engine) { settings(true); return }
  if (text.includes(engine.byokKey)) { input.value='';show(t('请勿在对话中输入密钥。','Keep keys out of chat.'),'error');return }
  task(async signal=>{
    const peer=!el('peerBox').hidden
    let target
    if (peer) {
      const peerInput=el('peerURL').value.trim()
      if(peerInput.includes(engine.byokKey)) throw Error('Keep keys out of network URLs.')
      const url=endpoint(peerInput)
      target=url.href
      if (!await ask(t('加载外站网络并发送以下问题？','Load peer and ask this question?'),url.origin,
        target+'\n\n'+text+'\n\n'+t('允许读取网络定义和外站工具。本次使用你的模型，可能产生费用。','Allow its network and site tools for this request. Your provider may charge for model use.'),
        signal,t('允许一次','Allow once'))) {
        show(t('已取消，未连接外站。','Cancelled. No peer contacted.'),'receipt')
        return
      }
      if (!guest) peerMode(false)
    }
    settings(false)
    el('intro').hidden=true
    input.value=''
    show(text,'visitor')
    const answer=await run(engine,text,target,signal)
    signal.throwIfAborted()
    if (!lastFailure) {
      show((target?new URL(target).origin+'\n':'')+(answer || t('没有返回答案。','No answer returned.')))
      if (!target && !attempted.size && player?.state().status==='idle') {
        for (const [title,button] of choices) {
          if (!answer?.includes(title)) continue
          const choice=document.createElement('button')
          choice.textContent='▷  '+title
          choice.onclick=()=>button.click()
          log.lastElementChild.append(choice)
          choice.scrollIntoView({block:'nearest'})
        }
      }
    }
  })
}
