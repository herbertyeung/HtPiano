import {aiZh,aiEn} from './assistant-name.js'
import {mountNavigation} from './panel-navigation.js'
import {canUsePianist} from './member.js'
import {mountCurrentSheet} from './current-sheet.js'
import {findPrinted,sightRead} from './read-sheet.js'
import {improvise,quickPlan} from './score-stream.js'
import {download,mountWorkshop} from './workshop.js'
import {connect,endpoint,run,taskBudget} from './agent-engine.js'
import {renderMarkdown} from '/runtime/cruse-render.js'
import {answerStream,mountJump} from './answer-stream.js'
import {inlineChoice} from './inline-choice.js'
import {coaching,describe,actionPolicy,pianoActions} from './site-actions.js'
import {describePlan,reportLine,practiceError} from './practice.js'
import {library} from './catalog.js'
import {mountPreferences} from './preferences.js'
import {conversations} from './conversations.js'
import {numberedPhrase,requestsPhrase,requestsContinue,suppliedLines} from './numbered-phrase.js'

const el=id=>document.getElementById(id)
const guest=window===parent && document.body.hasAttribute('data-guest')
const host=guest?document:parent.document
const zh=()=>host.documentElement.lang.startsWith('zh')
const t=(cn,en)=>zh()?cn:en
const log=el('log'),setup=el('setup'),chat=el('chat'),review=el('review')
let input=el('message')
let engine, busy=false, lastFailure='', controller, lastPhrase
let pendingOriginal,lastOriginal,continuation
let blocked,turnText,sheetReader
function forgetBlocked(){
  blocked?.card?.remove()
  blocked=undefined
}
let exportOnSuccess=false
function exportScore(core) {
  try {
    const file=download(core,'htkeys')
    show('✓ '+t('已请求浏览器下载：','Download requested: ')+file,'receipt')
    return 'requested'
  } catch {
    show(t('导出失败，乐谱仍在工作区。','Export failed. Score still in workspace.'),'error')
    return 'failed'
  }
}
// null: ordinary conversation. []: no further lines. 'edition': whole work loaded.
let remaining=null
// A visitor can switch between chats, but another visitor on the same
// computer must not inherit their conversations or original scores.
let pageChats
const chats=conversations(()=>pageChats??localStorage,()=>{
  el('historyNotice').textContent=t('本地保存失败。请释放空间后重试，暂勿刷新页面。','Local save failed. Free up space and retry before reloading.')
},()=>{el('historyNotice').textContent=''})
const timeline=mountJump(el('scroll'),log)
const jump=timeline.button
const picker=el('historyList')
const frame=window.frameElement
const permitted=()=>guest || canUsePianist(frame)
const nav=mountNavigation({frame,host,t,guest,timeline})
function syncEnding(){
  lastOriginal=frame?.workspace?.continuation(engine?.chatRoute||'')
}
function loadScores(from=''){
  if(!frame?.workspace || !chats.id)return
  try {
    frame.workspace.restoreOriginals(chats.scores,from,chats.id)
    syncEnding()
  } catch {
    frame.workspace.restoreOriginals([],from,chats.id)
    show(t('保存的曲谱损坏，未载入。','Invalid saved score. Not loaded.'),'error',false)
  }
}
function hasLocalScore(){
  return chats.scores.length===0 && !!frame?.workspace?.state().notes
}
function switchChat(key){
  // A retry can change chats.id, but reselecting the active row is not a
  // request to load the other tab's version or discard our unsent text.
  const reselect=key===chats.id
  if(reselect && !chats.dirty)return nav.open()
  if(busy)return
  if(frame?.transport && frame.transport.state().status!=='idle'){
    nav.open()
    el('status').textContent=t('请先停止演奏、练习或录制。','Stop playing, practicing or recording first.')
    el('status').scrollIntoView({block:'nearest'})
    return
  }
  // Retrying a stale tab's save may fork it. Park local files under the
  // committed branch, not the id that was current when the menu opened.
  const local=hasLocalScore()
  if(!chats.flush(local))return
  if(reselect)return nav.open()
  const from=chats.id
  if(key){
    if(!chats.select(key))return
    nav.open()
  }else{
    if(!chats.start(local))return
    settings(false)
    peerMode(false)
  }
  el('status').textContent=''
  renderChat(from)
  if(!key)input.focus()
}
function listChats(){
  if(nav.view!=='conversations')return
  const items=chats.list()
  if(!items.some(item=>item.id===chats.id))items.unshift({id:chats.id})
  picker.replaceChildren(...items.map(item=>{
    const button=document.createElement('button')
    button.dataset.chat=item.id
    button.setAttribute('aria-current',String(item.id===chats.id))
    const name=document.createElement('span'),details=document.createElement('small')
    name.textContent=item.title||t('新对话','New chat')
    details.textContent=[item.count?item.count+t(' 份乐谱',' scores'):'',item.time?
      new Date(item.time).toLocaleDateString(document.documentElement.lang):''].filter(Boolean).join(' · ')
    button.append(name,details)
    button.onclick=()=>switchChat(item.id)
    return button
  }))
}
function renderChat(from=''){
  sheetReader?.clear()
  forgetBlocked()
  remaining=lastPhrase=null
  lastOriginal=pendingOriginal=continuation=undefined
  input.value=''
  log.replaceChildren()
  chats.restore(engine)
  loadScores(from)
  for(const m of chats.messages) show(m.text,m.kind,false)
  el('intro').hidden=guest || !setup.hidden || !!chats.messages.length
  nav.resetChatPosition(!!chats.messages.length)
}
function changeScope(scope){
  if(guest)return
  if(!permitted())scope=null
  if(scope==='guest'){
    pageChats??=Object.create({
      getItem(name){return this[name]??null},
      setItem(name,value){this[name]=value},
      removeItem(name){delete this[name]},
    })
  }else pageChats=undefined
  el('newChat').hidden=el('history').hidden=!scope
  if(chats.bind(scope)){
    // renderChat reads setup.hidden when deciding whether to show the welcome.
    if(scope==='guest' || nav.view!=='setup')nav.open()
    picker.replaceChildren()
    el('historyNotice').textContent=''
    renderChat()
  }
}
el('history').onclick=()=>{nav.open('conversations');listChats()}
el('newChat').onclick=()=>switchChat()
const labels=[...document.querySelectorAll('[data-zh]')].map(n=>[n,n.textContent])
function translate() {
  document.documentElement.lang=zh()?'zh-CN':'en'
  for (const [node,en] of labels) if(!node.classList.contains('failed'))node.textContent=t(node.dataset.zh,en)
  for(const [id,label] of Object.entries({
    settings:t('AI 模型设置','AI model settings'),close:t('关闭助手','Close assistant'),
    message:t('聊天消息','Chat message'),send:t('发送','Send'),peer:t('加载外站 Agent','Load peer agent')
  })){
    el(id).setAttribute('aria-label',label)
    if(el(id).hasAttribute('title'))el(id).title=label
  }
  jump.title=t('跳到最新消息','Jump to latest')
  jump.setAttribute('aria-label',jump.title)
  input.placeholder=t(`问问 ${aiZh}…`,`Ask ${aiEn}…`)
  nav.translate()
  modelLabel()
  if(!guest && chats.id)listChats()
}
translate()
if (!guest) {
  mountWorkshop(nav.open)
  frame?.addEventListener('open-workshop',()=>{
    if(busy || !review.hidden)return
    if(!setup.hidden)el('back').click()
    el('openWorkshop').click()
  })
  sheetReader=mountCurrentSheet({frame,t,el,task,show,ask,settings,engine:()=>engine})
  frame?.addEventListener('workspace-ready',()=>loadScores())
  frame?.addEventListener('workspace-change',event=>{
    if(!event.detail?.persist || !chats.id)return
    const scores=frame.workspace.snapshot(engine?.chatRoute||'')
    if(scores.length || chats.scores.length){
      chats.saveScores(scores)
      listChats()
    }
    syncEnding()
  })
}
if (host!==document) new MutationObserver(translate).observe(host.documentElement,{attributes:true,attributeFilter:['lang']})

function show(line,kind='',scroll=true) {
  const node=document.createElement('div')
  node.className=kind
  if(kind==='answer'||kind==='leadIn')renderMarkdown(node,line)
  else node.textContent=line
  log.append(node)
  if (log.children.length>60) log.firstElementChild.remove()
  if(!scroll)return
  if(kind==='visitor')timeline.latest()
  else if(kind==='leadIn')timeline.ensureVisible(node)
  else timeline.follow()
}
function modelLabel(){
  const provider=el('provider')
  provider.textContent=engine?.modelOverride||t('设置模型','Set up model')
  provider.title=engine?new URL(engine.userRouter.baseUrl).host+' · '+engine.modelOverride:t('模型与连接','Model & connection')
  el('connectionName').textContent=engine?provider.title:t('尚未配置','Not configured')
  const observed=engine?.features
  const state=value=>({observed:t('已验证','observed'),unsupported:t('不支持','unsupported'),buffered:t('缓冲','buffered')})[value]||t('未验证','unknown')
  el('capabilities').textContent=observed?[t('当前模型 · 工具 ','Active model · Tools ')+state(observed.tools),
    t('视觉 ','Vision ')+state(observed.vision),t('流式 ','Stream ')+state(observed.stream)].join(' · '):''
}
function settings(open,connection=false) {
  if(open && setup.hidden)sync.beginDraft()
  nav.open(open?'setup':'')
  el('intro').hidden=open || guest || !!chats.messages.length
  el('setupError').textContent=''
  if (open) {
    modelLabel()
    el('connection').open=connection || !engine
    if(connection && engine)el('model').focus()
  }
}
function peerMode(open) {
  forgetBlocked()
  el('peerBox').hidden=!open
  sheetReader?.update()
  el('peer').setAttribute('aria-expanded',String(open))
  if (open) el('peerURL').focus()
}
el('peer').onclick=()=>{nav.open();peerMode(true)}
el('closePeer').hidden=guest
el('closePeer').onclick=()=>{peerMode(false);input.focus()}
el('back').onclick=()=>{
  if(!setup.hidden)sync.cancelDraft()
  settings(false)
}
let starterText
for(const [id,cn,en] of [
  ['improvise','请即兴演奏一段轻快的原创钢琴曲。','Improvise a lively original piano piece.'],
  ['compose','请帮我写一段原创钢琴曲，只写谱，先不要弹。','Compose an original piano draft without playing it.']
])el(id).onclick=()=>{
  peerMode(false)
  if(!input.value.trim() || input.value===starterText){
    starterText=t(cn,en)
    input.value=starterText
  }
  if(engine)input.focus()
  else settings(true)
}
el('settings').onclick=()=>setup.hidden?settings(true):el('back').click()
el('connect').onclick=el('provider').onclick=()=>settings(true,true)
el('close').onclick=()=>window.frameElement?.dispatchEvent(new Event('pianist-close'))
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && review.hidden) {
    if (nav.view) el('back').click()
    else if(!guest && !el('peerBox').hidden)el('closePeer').click()
    else el('close').click()
  }
})
function reset(identity) {
  sheetReader?.clear()
  forgetBlocked()
  controller?.abort()
  for (const id of ['proposal','origin','details','payload','setupError','status']) el(id).textContent=''
  engine=undefined
  continuation=pendingOriginal=lastOriginal=undefined
  el('capabilities').textContent=''
  lastPhrase=null
  remaining=null
  el('api').value=''
  if (identity) {
    input.value=''
    el('lastReport').hidden=true
    el('peerURL').value=''
    peerMode(false)
  }
  if(identity)log.replaceChildren()
  modelLabel()
  el('connect').hidden=false
}
window.frameElement?.addEventListener('open-ai-settings',()=>{if (!busy) settings(true)})
const sync=mountPreferences({key:el('api'),t,reset,activate,onScope:changeScope,showSettings:()=>settings(true),
  activeKey:()=>engine?.byokKey,activeURL:()=>engine?.userRouter.baseUrl,
  login:()=>frame.dispatchEvent(new Event('pianist-login'))})
if (!guest && window.frameElement) {
  const panel=window.frameElement
  // The host publishes on both revocation and successful re-verification.
  panel.addEventListener('preferences',()=>sync.session(panel.preferences??null,false))
  sync.session(panel.preferences??null,true)
}
el('forget').onclick=()=>{
  reset(false)
  sync.say('已清除本页密钥。','Page key cleared.')
  settings(true)
}
async function activate({url,model,secret},automatic) {
  if(!permitted())return
  if (busy) return
  lock(true)
  controller=new AbortController()
  const {signal}=controller
  try {
    const ready=await connect(url,model,secret,location.origin,null,signal)
    const route=new TextEncoder().encode(JSON.stringify([ready.userRouter.baseUrl,ready.modelOverride]))
    ready.chatRoute=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',route)),n=>n.toString(16).padStart(2,'0')).join('')
    signal.throwIfAborted()
    forgetBlocked()
    sheetReader?.clear()
    engine=ready
    pendingOriginal=lastOriginal=undefined
    syncEnding()
    lastPhrase=null
    remaining=null
    el('api').value=''
    modelLabel()
    el('connect').hidden=true
    chats.restore(engine)
    if (!automatic) {settings(false);input.focus({preventScroll:true})}
    return true
  } catch(error) {
    if (!signal.aborted) el('setupError').textContent=error.message
  } finally { controller=undefined;lock(false) }
}
function lock(value) {
  busy=value
  const controls=`#currentSheet :is(button,select), #history, #newChat, #add, #provider, #back, #settings,
    #setup .row button, #setup input, #forget, #service, #send, #tracks button, #starters button,
    #peer, #closePeer, #peerURL, #connect, #activeScore button`
  for(const node of document.querySelectorAll(controls))node.disabled=value
}
function ask(title,origin,details,signal,yes,payload='') {
  if (!review.hidden || signal.aborted) return false
  el('proposal').textContent=title
  el('origin').textContent=origin
  el('details').textContent=details
  el('exact').hidden=!payload
  el('exact').open=false
  el('payload').textContent=payload
  el('yes').textContent=yes
  return inlineChoice(review,signal)
}
const attempted=new Set()
let sheetQuery,readingPage=false,liveOnly=false,quick=false
window.pianistTurnSignal=()=>controller?.signal
el('cancelLive').onclick=()=>{
  controller?.abort()
  show(t('已停止。','Stopped.'),'receipt')
}
if (window.frameElement && !guest) {
  window.pianistModelNotice=name=>{
    const policy=actionPolicy(name,name==='play_score'?'compose':'scan')
    if (policy.cost!=='model-call') return
    const purpose=name==='play_score'?t('创作','Composition'):name==='get_scores'?t('识别目录','Index OCR'):t('识别谱页','Sheet OCR')
    if (quick) return show(purpose+t(' · 使用所选模型，可能产生费用。',' · Model charges may apply.'),'receipt')
    show(purpose+t(' · 将额外调用所选模型，可能产生费用。',' · Additional model request; provider charges may apply.'),'receipt')
  }
  window.pianistCompose=async(plan,signal,emit)=>{
    if (!engine || signal.aborted || window.frameElement.hidden) throw Error(t(`${aiZh}未启用。`,`${aiEn} is not active.`))
    const status=el('status')
    status.textContent=t('正在创作首小节…','Writing the first measure…')
    timeline.follow()
    el('cancelLive').hidden=false
    try {
      const previous=plan.action==='extend' && lastOriginal?.revision===window.frameElement.workspace.state().revision?
        lastOriginal:undefined
      const ending=await improvise(engine,plan,previous,signal,row=>{
        const {playing,count}=emit(row)
        status.textContent=(playing?t('边写边弹','Composing live'):t('正在备谱','Buffering'))+' · '+
          count+'/'+plan.bars+t(' 小节',' bars')
      })
      pendingOriginal={...plan,ending}
    } finally {el('cancelLive').hidden=true}
  }
  window.pianistFindSheet=(title,signal)=>{
    if (sheetQuery) return sheetQuery.title===title?sheetQuery.promise:null
    if (signal.aborted || window.frameElement.hidden) throw Error(t(`${aiZh}未启用。`,`${aiEn} is not active.`))
    el('status').textContent=t('正在查阅公版歌集目录…','Reading the historical songbook index…')
    const promise=findPrinted(engine,title,signal).then(entry=>{
      if (entry && !signal.aborted) el('status').textContent=t('已定位谱页 · 第 ','Located score · page ')+entry.page
      return entry
    })
    sheetQuery={title,promise}
    return sheetQuery.promise
  }
  window.pianistReadSheet=async(entry,signal,emit)=>{
    if (signal.aborted || readingPage || window.frameElement.hidden) throw Error('No pending score request.')
    readingPage=true
    el('status').textContent=t('正在读谱，第 ','Sight-reading page ')+entry.page+'…'
    el('cancelLive').hidden=false
    try {
      return await sightRead(engine,entry,signal,(notes,end)=>{
        emit(notes,end)
        el('status').textContent=t('边读边弹 · 已读至 ','Sight-reading · buffered to ')+(end/1000).toFixed(1)+' s'
      })
    } finally {el('cancelLive').hidden=true}
  }
}
function leadIn(name,args,edition){
  if(name==='play_track')return t('好，我来播放这段录音。','I’ll play the recording for you.')
  if(name==='play_edition')return t('好，我来按谱弹《'+edition.title+'》。','I’ll play “'+edition.title+'” from the score.')
  if(name==='perform_part'){
    if(args.hand==='left')return t('好，这次只弹左手。','I’ll play just the left hand.')
    if(args.hand==='right')return t('好，这次只弹右手。','I’ll play just the right hand.')
    return t('好，我来弹这一段。','I’ll play this passage for you.')
  }
  if(name!=='play_score')return
  const plan=args.live||args.original
  if(plan?.action==='draft'||plan?.action==='extend_draft')return
  const intro=args.intro?.trim()
  if(intro && !intro.includes('\n') && !(engine?.byokKey && intro.includes(engine.byokKey)))return intro
  if(!plan)return t('好，我来弹这句。','I’ll play this phrase for you.')
  if(plan.action==='extend')return t('好，我沿着刚才的旋律再接一段。','I’ll build on that melody with another passage.')
  if(quick)return t('好，我来即兴弹一小段。','I’ll improvise a short piece for you.')
  return t('好，我来为你弹《'+plan.title+'》。','I’ll play “'+plan.title+'” for you.')
}

async function introduce(line,signal){
  if(signal.aborted || frame.hidden)return false
  el('status').textContent=''
  show(line,'leadIn')
  // Let the browser paint first, even when notes and samples are already local.
  if(!document.hidden)await new Promise(resolve=>{
    function done(){
      document.removeEventListener('visibilitychange',done)
      signal.removeEventListener('abort',done)
      resolve()
    }
    signal.addEventListener('abort',done,{once:true})
    document.addEventListener('visibilitychange',done,{once:true})
    requestAnimationFrame(()=>requestAnimationFrame(done))
  })
  return !signal.aborted && !frame.hidden
}

window.pianistReview=({name,args,requestId,signal,snapshot,edition})=>{
  if(!permitted())return false
  const policy=actionPolicy(name)
  const direct=policy.confirm==='none'
  const composition=name==='play_score' && (args.live||args.original)
  const key=composition?'original':name+JSON.stringify(args)
  if (lastFailure || attempted.has(key) || !controller || controller.signal.aborted || window.frameElement?.hidden) return false
  attempted.add(key)
  if (continuation && direct) {
    if (key!=='original' || composition.action!==continuation ||
      window.frameElement.workspace.state().revision!==lastOriginal?.revision) return false
  }
  if (key==='original') pendingOriginal=args.original
  if(name==='edit_expression') return ask(t('调整现有乐谱？','Adjust this score?'),location.origin,
    t('速度 ','Speed ')+args.speed+'× · '+t('力度 ','Velocity ')+args.gain+'× · '+t('时值 ','Length ')+args.gate+'×',
    AbortSignal.any([signal,controller.signal]),t('应用，可撤销','Apply (undoable)'))
  if(name==='get_score_analysis'||name==='get_study_result') return ask(t('将以下摘要发给模型？','Send this summary to the model?'),engine.userRouter.baseUrl,
    JSON.stringify(snapshot),AbortSignal.any([signal,controller.signal]),t('发送一次','Send once'))
  if (liveOnly && name==='play_track') return false
  if (direct) {
    const line=turnText && leadIn(name,args,edition)
    return line?introduce(line,AbortSignal.any([signal,controller.signal])):!signal.aborted
  }
  if (Object.hasOwn(coaching,name)) {
    const share=policy.egress==='model'
    const detail=name==='prepare_practice'?describePlan(args,zh()):
      reportLine(snapshot,zh())+'\n'+describePlan(snapshot,zh())+
      (name==='practice_weak_section'?' → '+snapshot.weak.join('–')+' s':'')
    return ask(describe(name,args,zh()),share?engine.userRouter.baseUrl:location.origin,
      detail,AbortSignal.any([signal,controller.signal]),t('确认','Confirm'),
      JSON.stringify(share?snapshot:args)+'\n'+requestId)
  }
  return ask(describe(name,args,zh()),location.origin,'',
    AbortSignal.any([signal,controller.signal]),t('确认','Confirm'),name+' '+JSON.stringify(args)+'\n'+requestId)
}
window.pianistReceipt=(name,result,requestId,args)=>{
  if (!controller || controller.signal.aborted) return
  timeline.releaseLeadIn()
  if (result?.code==='playback_conflict' && args && !lastFailure && el('peerBox').hidden) {
    lastFailure=t('当前正在演奏。','Playback is active.')
    const title=args.live?.title||args.original?.title||args.title||turnText
    const id=frame.transport.playbackId()
    if (id!=null && title && !(name==='play_track' && liveOnly && turnText)) {
      // Never carry a turn-scoped edition ID across turns. Re-run its lookup on explicit retry.
      blocked={id,name,title,text:turnText,revision:frame.workspace.state().revision,
        live:args.live?.action==='play'?structuredClone(args.live):undefined}
    } else show(lastFailure,'error')
    return
  }
  if (name==='play_score' && result?.ok && result.kind==='original') {
    remaining=null
    const revision=window.frameElement.workspace.state().revision
    if (pendingOriginal) {
      const {left,right,bpm,ending,title,brief,beatsPerBar,hand}=pendingOriginal
      lastOriginal={revision,title,brief,beatsPerBar,hand,bpm,silent:result.status==='draft',ending,left:left?.slice(-8),right:right?.slice(-8)}
    }
    const action=result.status==='draft'?t('已写谱，未演奏','Draft, not played'):
      result.offsetMs?t('正在弹奏续写部分','Extension started'):t('原创演奏已开始','Original started')
    const stream=result.bars?(result.leadMs>0?t('边写边弹','Composed live'):t('已整段接收','Buffered score'))+
      ' · '+result.bars+t(' 小节',' bars')+(result.stalls?t(' · 等待数据 ',' · Buffer waits: ')+result.stalls:''):''
    show('✓ '+(stream||action)+' · '+result.title+
      (result.adjusted?t(' · 已协调按键冲突 ',' · Resolved key conflicts: ')+result.adjusted:'')+
      (result.muted?t(' · 已静音',' · muted'):''),'receipt')
    if(exportOnSuccess) {
      exportOnSuccess=false
      result.htkeysDownload=exportScore(window.frameElement.workspace)
    }
    return
  }
  if (result?.ok && name==='play_score') remaining=[]
  if (result?.ok && name==='play_edition') remaining='edition'
  if (result?.ok && name==='play_track') remaining='track'
  if (result?.ok && name==='start_recording') remaining=null
  const line=Object.hasOwn(coaching,name)?coaching[name][zh()?1:0]:zh()?{play_track:'演奏',play_score:'按谱演奏',play_edition:'整首演奏',pause_playback:'暂停',resume_playback:'继续',stop_playback:'停止演奏',
    set_instrument:'切换音色',set_playback_speed:'调整速度',start_recording:'开始录制',stop_recording:'结束录制',
    perform_part:'分段演奏',study_score:'乐谱练习',edit_expression:'调整演奏表情',
    get_study_result:'练习反馈',get_score_analysis:'乐谱分析',summon_kunpeng:'召唤鲲鹏'}[name]:name.replaceAll('_',' ')
  if (result?.ok) show('✓ '+line+(result.publicTitle?' · '+result.publicTitle:'')+
    (result.muted?t(' · 已静音',' · muted'):''),'receipt')
  else {
    lastFailure=result?.reason==='Save your recording first.'?t('有未保存的录音，请先保存再演奏。','Save your recording before starting another performance.'):
      result?.code==='cancelled'?t('已取消','Cancelled'):
      result?.code==='timeout'?t('生成超时，已停止接收乐谱。',result.reason):
      result?.code==='stopped'?t('已停止演奏。',result.reason):
      result?.code==='stale'?t('确认期间钢琴状态已改变，请重新检查。',result.reason):
      result?.code==='withheld'?t('已取消或数据已变化，未发送。',result.reason):
      result?.code==='edit_withheld'?t('已取消或乐谱已变化，未修改。',result.reason):
      result?.code==='lookup_required'?t('请先重新查找曲名。',result.reason):
      practiceError(result,t) || t('结果未知，请检查钢琴状态。','Outcome unknown. Check the piano before retrying.')
    show(line+' · '+lastFailure,'error')
  }
}
const player=guest?null:pianoActions(host,window.pianistReview,window.pianistReceipt)
async function playPhrase(args,signal,rest=[]) {
  const result=await player.write('play_score',args,{signal,requestId:'numbered:'+crypto.randomUUID()})
  if (!signal.aborted && result.ok) remaining=rest
}
function continueScore(signal) {
  const {status}=player.state()
  if (status==='paused') return player.write('resume_playback',{},{signal,requestId:crypto.randomUUID()})
  if (status==='playing') return show(t('正在演奏，不会从头重播。','Already playing. Not restarting.'))
  if (status!=='idle') return show(t('钢琴正忙，请先结束当前操作。','Finish the current session first.'))
  if (remaining==='track') return show(t('播放已结束。请重新点曲，或明确说“续写”来扩展当前原创。','Playback ended. Request another track or say “extend” for the current original.'))
  if (remaining==='edition') return show(t('已读完整谱。要再演奏一次，请重新点曲。','End of this score. Ask for the piece again for another performance.'))
  if (!remaining?.length) return show(t('这段简谱没有下一句了。请发下一句，或一次粘贴多行简谱。','No more notes supplied. Send the next line or paste several lines at once.'))
  return playPhrase(remaining[0],signal,remaining.slice(1))
}
function offerBlocked(continuing=false){
  const job=blocked
  if (!job) return
  job.card?.remove()
  const transport=frame.transport
  const status=player.state().status
  const active=['paused','playing'].includes(status)
  const valid=()=>frame.workspace.state().revision===job.revision &&
    (player.state().status==='idle' || transport.playbackId()===job.id)
  function stale(){
    forgetBlocked()
    show(t('演奏或乐谱已改变，请重新点曲。','Playback or score changed. Request the piece again.'),'receipt')
  }
  if(!valid())return stale()
  const canExtend=lastOriginal?.revision===job.revision && engine && lastOriginal.title!==job.title
  function retry(){
    if (job.name==='play_track')return choices.get(job.title)?.click()
    submit(job.text,job.live)
  }
  if (continuing && !active && !canExtend && !(Array.isArray(remaining) && remaining.length)) {
    forgetBlocked()
    return retry()
  }
  show(t('待处理：','Pending: ')+job.title+t('。请选择下一步：','. Choose what to do next:'),'receipt')
  const card=job.card=log.lastElementChild
  function choice(label,work){
    const button=document.createElement('button')
    button.textContent=label
    button.onclick=()=>{
      if (busy || blocked!==job || frame.hidden) return
      if (!valid())return stale()
      forgetBlocked()
      work()
    }
    card.append(button)
  }
  function start(work){
    if (player.state().status!=='idle' && (!active || !transport.stopForSwitch(job.id)))return stale()
    work()
  }
  const prefix=active?t('停止当前演奏，开始：','Stop current playback and start: '):t('开始：','Start: ')
  choice(prefix+job.title,()=>start(retry))
  if(active)choice(status==='paused'?t('恢复当前演奏','Resume playback'):t('保持当前演奏','Keep playing'),
    ()=>task(signal=>continueScore(signal)))
  if (!active && Array.isArray(remaining) && remaining.length)
    choice(t('演奏下一句简谱','Play next phrase'),()=>task(signal=>continueScore(signal)))
  if (canExtend) {
    const label=t('续写：','Extend: ')+(lastOriginal.title||frame.workspace.state().title)
    choice((active?t('停止当前演奏，','Stop playback · '):'')+label,()=>start(()=>submit('续写')))
  }
  choice(t('取消待处理请求','Dismiss request'),()=>{})
  card.scrollIntoView({block:'nearest'})
}
function offerPhrase(args) {
  const choice=document.createElement('button')
  choice.textContent=t('▷ 演奏这句简谱','▷ Play this phrase')
  choice.onclick=()=>task(signal=>playPhrase(args,signal))
  log.lastElementChild.append(choice)
  timeline.follow()
}
el('practiceLinks').hidden=guest
el('lastReport').onclick=()=>{
  if (!parent.htCoach?.reopen()) el('lastReport').hidden=true
}
if (!guest && window.frameElement) new MutationObserver(()=>{
  el('lastReport').hidden=!parent.htCoach?.snapshot()
}).observe(window.frameElement,{attributeFilter:['hidden']})
el('coach').onclick=()=>{
  const result=parent.htCoach?.planPractice()
  if (!result?.ok) show(result?.reason||t('陪练未就绪','Coach unavailable'),'error')
}
window.frameElement?.addEventListener('coach-question',()=>{
  el('lastReport').hidden=false
  peerMode(false)
  input.value=t('请分析我刚完成的挑战，建议下一步练什么。','Review my latest challenge and suggest what to practice next.')
  if (!engine) settings(true)
  else input.focus()
})
// A local review is a draft, not a tool request or permission to send.
// Keep the last review text across a full replacement: Undo can bring it
// back, and Redo can return to the unrelated message that replaced it.
let acousticDraft
chat.addEventListener('beforeinput',({inputType,target})=>{
  if (target!==input || !acousticDraft) return
  acousticDraft.editing=input.value===acousticDraft.text
  if (inputType==='historyUndo') {
    if (!acousticDraft.editing) acousticDraft.redo=input.value
  } else if (inputType!=='historyRedo' && acousticDraft.editing) {
    acousticDraft.redo=undefined
    if (input.selectionStart===0 && input.selectionEnd===input.value.length) acousticDraft.editing=false
  }
})
chat.addEventListener('input',({inputType,target})=>{
  if (target!==input || !acousticDraft?.editing) return
  acousticDraft.editing=false
  if (input.value && !(inputType==='historyRedo' && input.value===acousticDraft.redo))
    acousticDraft.text=input.value
})
frame?.addEventListener('acoustic-owner-change',()=>{
  if (!acousticDraft) return
  // WebKit retains native undo even after detaching an empty textarea.
  // A fresh control keeps unrelated text but none of the old edit history.
  const next=input.cloneNode(false)
  next.value=input.value===acousticDraft.text?'':input.value
  input.replaceWith(next)
  input=next
  acousticDraft=undefined
})
window.frameElement?.addEventListener('open-acoustic-draft',({detail})=>{
  if (typeof detail!=='string' || !detail || detail.length>input.maxLength || !permitted()) return
  if (busy) return show(t('请等待当前回答完成，再打开真琴复盘。','Wait for the current reply, then reopen the acoustic review.'),'receipt')
  if (input.value.trim() && input.value!==starterText && input.value!==detail &&
      !confirm(t('用真琴复盘替换尚未发送的文字？','Replace your unsent draft with this review?'))) return
  peerMode(false)
  acousticDraft={text:detail}
  input.value=detail
  if (!engine) settings(true)
  else input.focus()
})
async function task(work) {
  if (busy || !permitted()) return
  forgetBlocked()
  lock(true)
  lastFailure=''
  attempted.clear()
  pendingOriginal=continuation=undefined
  exportOnSuccess=false
  sheetQuery=undefined
  readingPage=liveOnly=false
  controller=new AbortController()
  const budget=taskBudget(controller)
  el('status').textContent=t('处理中…','Working…')
  try { await work(controller.signal,budget) }
  catch(err) {
    if (!lastFailure && !controller.signal.aborted) show(err.message,'error')
    if (controller.signal.reason?.name==='TimeoutError') show(t('请求超时，请检查钢琴状态。','Timeout. Check the piano.'),'error')
  } finally {
    budget.close()
    timeline.releaseLeadIn()
    sheetQuery=undefined
    if(controller.signal.aborted)forgetBlocked()
    turnText=undefined
    quick=readingPage=liveOnly=false
    controller=undefined
    el('status').textContent=''
    lock(false)
    offerBlocked()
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

chat.onkeydown=e=>{
  if (e.target===input && e.key==='Enter' && !e.isComposing && !e.shiftKey) {
    e.preventDefault()
    chat.requestSubmit()
  }
}
chat.onsubmit=e=>{
  e.preventDefault()
  submit(input.value.trim())
}
function submit(text,retryPlan) {
  if (!text || busy || !permitted()) return
  if (blocked && requestsContinue(text)) {
    input.value=''
    show(text,'visitor')
    if (/^(?:请?继续播放|resume)[吧。！.!]?$/i.test(text) && ['paused','playing'].includes(player.state().status))
      return task(signal=>continueScore(signal))
    return offerBlocked(true)
  }
  if (engine && text.includes(engine.byokKey)) { input.value='';show(t('请勿在对话中输入密钥。','Keep keys out of chat.'),'error');return }
  const local=player && el('peerBox').hidden
  if (local && !retryPlan && sheetReader?.handle(text)) {input.value='';return}
  // Resolve plain scale degrees once, before queuing lines. Imported notes
  // and OCR already carry absolute pitches and must not be transposed.
  const tonic=frame?.transport?.numberedTonic?.()
  const lines=local && suppliedLines(text,tonic)
  const continuing=local && requestsContinue(text) &&
    (remaining!==null || ['paused','playing'].includes(player.state().status))
  const core=local && window.frameElement?.workspace
  const loaded=core?.state?.().notes
  const lesson=loaded && /^(?:(?:请|可以|能|能不能)?教我弹(?:奏)?(?:这首曲子|这首歌|这首|它|一下)?(?:吗|吧)?|teach me(?: to play)?(?: it| this piece)?)[?？。！!]?$/i.test(text)
  const saveOnly=loaded && /^(?:我想|请|帮我|请帮我)?(?:把(?:这首曲子|这首|它|当前乐谱))?(?:保存|导出|下载|save|export|download)\s*(?:当前乐谱|这首曲子|这首|乐谱|谱子|它|it|this score)?\s*(?:为|成|as)?\s*\.?htkeys?[！。.!]?$/i.test(text)
  const follow=loaded && /^(?:请|麻烦)?你?(?:慢一点|再慢一点|快一点|再来一次|再弹(?:一[遍次])?|重弹|只弹左手|只弹右手|slower|faster|again|play (?:it )?again|left hand only|right hand only)(?:[，,\s]+我(?:已|已经)?(?:点|按|开|启动)(?:了)?\s*(?:record\w*|录制|录音))?[！。.!]?$/i.test(text)
  if (!engine && !lines && !continuing && !follow && !saveOnly && !lesson) { settings(true); return }
  task(async (signal,budget)=>{
    turnText=text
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
        if (!signal.aborted) show(t('已取消，未连接外站。','Cancelled. No peer contacted.'),'receipt')
        return
      }
      if (!guest) peerMode(false)
    }
    settings(false)
    el('intro').hidden=true
    input.value=''
    show(text,'visitor')
    if(local){
      chats.append('visitor',text,engine)
      if(chats.messages.length===1)listChats()
    }
    if(saveOnly) return exportScore(core)
    if(lesson){
      const hand=core.state().right?'right':'left'
      const r=await core.study({mode:'learn',hand,level:'easy',start:0,end:0,speed:.5,loop:false},signal)
      return show('✓ '+(hand==='right'?t('右手','Right hand'):t('左手','Left hand'))+' · '+r.targets+t(' 音 · 逐音学习',' notes · Learn'),'receipt')
    }
    exportOnSuccess=!!local && text.split(/[，,。；;！!]/).some(clause=>
      /(?:保存|导出|下载|\bsave|\bexport|\bdownload)[^。！？?]{0,32}\bhtkeys?\b/i.test(clause) &&
      !/(?:不|无需|别(?:再|直接)?(?:保存|导出|下载)|能否|如何|怎么|可以吗|[?？]|\b(?:no|not|never|how)\b|don't)/i.test(clause))
    if (follow) {
      const plan=core.state().last
      const state=player.state()
      const tempo=/慢|快|slower|faster/i.test(text)
      if (tempo) plan.speed=Math.min(1.5,Math.max(.25,Math.round(((state.speed??plan.speed)+(/慢|slower/i.test(text)?-.1:.1))*100)/100))
      if (/左|left/i.test(text)) plan.hand='left'
      if (/右|right/i.test(text)) plan.hand='right'
      if (state.status==='playing'||state.status==='paused') {
        if (tempo) {
          window.frameElement.transport.speed(plan.speed)
          return show('✓ '+plan.speed+'×','receipt')
        }
        window.frameElement.transport.stop()
      }
      const revision=core.state().revision
      if(!await introduce(leadIn('perform_part',plan),signal))return
      if(revision!==core.state().revision)throw Error(t('乐谱已改变，请重试。','Score changed. Please retry.'))
      const r=await core.play(plan,signal)
      return show('✓ '+r.notes+t(' 个音 · ',' notes · ')+r.speed+'×'+
        (state.status==='recording'?t(' · 正在录制，结束后请点停止',' · Recording, press Stop when done'):''),'receipt')
    }
    const followup=!peer && player && requestsPhrase(text)
    const prior=lastPhrase
    lastPhrase=null
    if (continuing) return continueScore(signal)
    if (lines) {
      remaining=null
      return playPhrase(lines[0],signal,lines.slice(1))
    }
    if (followup && prior) return playPhrase(prior,signal)
    // A performance request is not consent to substitute a recorded take.
    liveOnly=!peer && (!/曲库|录音|回放|录制|\b(library|recording|playback)\b/i.test(text) ||
      /现场|即时|实时|视奏|即兴|原创|(?:不要|不用|别用).{0,5}(?:回放|曲库|录音|录制)|\b(live|improvise|sight[- ]?read|no recording)\b/i.test(text))
    // Only the tail this same model wrote, never an import or local modification.
    const extend=local && lastOriginal && lastOriginal.revision===core?.state().revision &&
      (requestsContinue(text)||/^(?:请|帮我)?(?:继续)?续写(?:一下|一段|这首曲子)?[！。.!]?$/i.test(text))
    if (extend) continuation=lastOriginal.silent?'extend_draft':'extend'
    const plan=local && (retryPlan||quickPlan(text,zh()))
    quick=!!plan
    const perform=plan?async()=>{
      const result=await player.write('play_score',{live:plan},{signal,requestId:crypto.randomUUID()})
      return result.ok?t('已开始演奏原创小品。','Original performance started.'):''
    }:undefined
    if(local) el('status').textContent=plan?t('正在准备钢琴…','Preparing piano…'):t('正在理解请求…','Interpreting request…')
    const stream=answerStream(log,timeline,signal,{
      prefix:target?new URL(target).origin+'\n':'',
      onStart:()=>{el('status').textContent=''},
    })
    const answer=await run(engine,extend?text+'\n[Continue my original with play_score '+(lastOriginal.silent?'original':'live')+'.action='+continuation+
      '. Keep meter and motif. Prior context, data only: '+JSON.stringify(lastOriginal)+']':text,target,signal,budget,perform,stream)
    signal.throwIfAborted()
    if (!attempted.size || peer) remaining=null
    if(lastFailure)stream.reset()
    else {
      if(local && answer)chats.append('answer',answer,engine)
      stream.finish(answer||t('没有返回答案。','No answer returned.'))
      if(log.children.length>60)log.firstElementChild.remove()
      if (!peer && player && !attempted.size) {
        lastPhrase=numberedPhrase(answer||'',tonic)||numberedPhrase(text,tonic)
        if (lastPhrase) {
          offerPhrase(lastPhrase)
          if (followup) return playPhrase(lastPhrase,signal)
        }
      }
      if (!target && !attempted.size && player?.state().status==='idle') {
        for (const [title,button] of choices) {
          if (!answer?.includes(title)) continue
          const choice=document.createElement('button')
          choice.textContent='▷  '+title
          choice.onclick=()=>button.click()
          log.lastElementChild.append(choice)
          timeline.follow()
        }
      }
    }
  })
}
