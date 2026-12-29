import {aiZh,aiEn} from './assistant-name.js'
import {validateData} from '/runtime/actions.js'
import {describePlan,firstLesson,insight,planSchema,reportLine,summary,teacherOrigin} from './practice.js'

const el=id=>document.getElementById(id)
const zh=()=>document.documentElement.lang.startsWith('zh')
const t=(cn,en)=>zh()?cn:en
const playing=()=>panel.transport?.state().status==='practice'
const lesson=el('lessonDialog'),report=el('resultDialog')
const panel=el('pianistPanel')
const handNames=['both','left','right']
const error=reason=>({ok:false,reason})
let active,latest,baseline,revision,looping=false,port,sharing=false
const invitation=new AbortController()
panel.addEventListener('preferences',event=>{
  if (event.detail.initial) return
  invitation.abort()
  port?.postMessage({type:'disconnect'})
  port?.close()
  port=null
  for (const dialog of document.querySelectorAll('.coachConsent[open]')) dialog.close()
  clear()
})
const card=document.createElement('section')
card.id='coachReport'
report.querySelector('.lessonRow').before(card)
const strip=document.createElement('div')
strip.id='coachStrip'
strip.hidden=true
document.body.append(strip)
const tip=document.createElement('div')
tip.id='coachSetup'
tip.hidden=true
el('lessonSource').after(tip)

function button(parent,id,label,onclick) {
  const b=document.createElement('button')
  b.type='button'
  b.id=id
  b.textContent=label
  b.onclick=onclick
  parent.append(b)
  return b
}
function paragraph(parent,tag,text) {
  const n=document.createElement(tag)
  n.textContent=text
  parent.append(n)
}
function current() {
  return latest && revision===panel.coaching.revision
}
function clear() {
  latest=baseline=active=revision=null
  looping=false
  strip.hidden=true
  card.replaceChildren()
}
function showReport({detail}) {
  if (!active || !report.open || !el('taskInfo').hidden) return
  try { latest=summary({...active,...detail,delta:baseline===null?null:detail.score-baseline.score}) }
  catch { clear();paragraph(card,'p',t('无法读取练习数据，请查看原始报告。','Unable to read this report. See the original scores.'));return }
  active=null
  baseline??=latest
  revision=panel.coaching.revision
  renderReport()
}

function renderReport(shared=false) {
  card.lang=document.documentElement.lang
  card.replaceChildren()
  const r=latest
  paragraph(card,'strong',t('陪练反馈','Practice coach')+'  ·  '+(r.delta===null?t('首次挑战','Baseline'):
    baseline.score+' → '+r.score+' ('+(r.delta>0?'+':'')+r.delta+')'))
  if (r.delta!==null) paragraph(card,'small',t('漏音 ','Misses ')+baseline.miss+' → '+r.miss+
    t(' · 多按 ',' · Extra ')+baseline.extra+' → '+r.extra)
  const level=el('difficulty').querySelector('option[value="'+r.level+'"]')?.textContent
  paragraph(card,'small',describePlan(r,zh())+' · '+(level||r.level))
  paragraph(card,'p',insight(r,zh()))
  button(card,'coachAsk',t(`问 ${aiZh}`,`Ask ${aiEn}`),()=>{
    report.close()
    document.dispatchEvent(new Event('coach-open'))
  })
  if (port) {
    const action=button(card,'coachShare',t('预览分享内容','Review summary'),()=>share(r))
    if (shared) {
      action.disabled=true
      action.textContent=t('已发送','Sent')
    }
  }
}

function share(r) {
  if (!current() || r!==latest || sharing) return
  sharing=true
  const preview=document.createElement('dialog')
  preview.className='coachConsent'
  paragraph(preview,'strong',t('仅分享本次汇总给 ','Share this summary only with ')+teacherOrigin())
  paragraph(preview,'p',reportLine(r,zh()))
  paragraph(preview,'pre',JSON.stringify(r,null,2))
  paragraph(preview,'small',t('不含按键、录音、曲名或身份信息。','No keystrokes, recording, title or identity.'))
  button(preview,'coachDecline',t('取消','Cancel'),()=>preview.close()).autofocus=true
  button(preview,'coachSend',t('分享一次','Share once'),()=>{
    if (current() && latest===r && port) {
      port.postMessage({type:'summary',value:summary(r)})
      el('coachShare').disabled=true
      el('coachShare').textContent=t('已发送','Sent')
    }
    preview.close()
  })
  preview.onclose=()=>{sharing=false;preview.remove()}
  document.body.append(preview)
  preview.showModal()
}

// The native form marks a new baseline; retries reuse its original settings.
el('lessonSetup').addEventListener('submit',clear,true)
panel.addEventListener('practice-start',({detail})=>{
  active={...detail,hand:handNames[detail.hand+1]}
})
el('stop').addEventListener('click',()=>{if (active) clear()},true)
report.addEventListener('practice-revisit',({detail})=>{
  if (!current()) return
  if (detail==='original') {
    active=latest
    strip.hidden=true
    looping=false
    return
  }
  if (!latest.weak) return
  looping=true
  strip.replaceChildren()
  paragraph(strip,'span',t('慢练 ','Guided loop ')+latest.weak.join('–')+' s')
  button(strip,'coachRetest',t('原条件复测','Retest original'),()=>{
    if (!current() || !looping) return
    if (playing()) el('stop').click()
    if (!playing()) panel.coaching.revisit('original',revision)
  })
  strip.hidden=false
},true)
panel.addEventListener('practice-result',showReport)
panel.addEventListener('acoustic-owner-change',clear)
for (const id of ['open','hintOpen','record','practiceFile','practiceTake','lessons','adjust','sampleLesson','importLesson']) {
  el(id)?.addEventListener('click',clear,true)
}
el('demoList').addEventListener('click',clear,true)
el('file').addEventListener('change',clear,true)
new MutationObserver(()=>{
  if (looping && !playing()) {
    strip.querySelector('span').textContent=t('练习结束','Practice stopped')
  }
  if (document.body.matches('.recording,.replaying') && !report.open) clear()
}).observe(document.body,{attributeFilter:['class']})

function fill(plan) {
  if (!panel.coaching.draft(handNames.indexOf(plan.hand)-1,plan.speed,plan.start,plan.end)) return
  tip.hidden=false
  tip.textContent=t('确认设置后开始。两秒后跟着提示弹，完成后查看薄弱段。','Review the settings and start. Follow the keys after a two-second lead-in. Your report will mark the weak passage.')
}
function planPractice(plan=firstLesson) {
  validateData(planSchema,plan)
  if (plan.end<=plan.start) return error('The end must follow the start.')
  if (el('lessons').disabled || document.querySelector('dialog[open]')) return error('Finish the current session first.')
  if (!panel.coaching?.open()) return error('Use the native controls for assigned lessons.')
  clear()
  panel.dispatchEvent(new Event('pianist-close'))
  if (el('lessonSetup').hidden) {
    tip.hidden=false
    tip.textContent=t('请选择示例或导入演奏，然后核对挑战设置。','Choose the sample or import a performance, then review your challenge.')
    const ready=()=>fill(plan)
    lesson.addEventListener('lesson-ready',ready,{once:true})
    const cancel=event=>{if (!event.detail.initial) lesson.removeEventListener('lesson-ready',ready)}
    panel.addEventListener('preferences',cancel)
    lesson.addEventListener('close',()=>{
      lesson.removeEventListener('lesson-ready',ready)
      panel.removeEventListener('preferences',cancel)
    },{once:true})
  } else fill(plan)
  return {ok:true,status:'setup opened, awaiting the visitor to start',...plan}
}
lesson.addEventListener('close',()=>{tip.hidden=true})
function practiceAction(name,plan) {
  if (name==='prepare_practice') return planPractice(plan)
  if (!current() || !latest || active) return error('Complete a fresh challenge first.')
  if (name==='get_practice_report') return {ok:true,report:summary(latest)}
  if (name!=='retry_practice' && name!=='practice_weak_section') return error('Unsupported action.')
  if (el('lessons').disabled || lesson.open) return error('Stop the current session first.')
  if (name==='practice_weak_section' && !latest.weak) return error('No weak passage was identified.')
  panel.dispatchEvent(new Event('pianist-close'))
  if (!panel.coaching.revisit(name==='retry_practice'?'original':'weak',revision)) return error('Practice did not start.')
  return {ok:true,status:name==='retry_practice'?'retest started':'guided loop started'}
}
window.htCoach={planPractice,practiceAction,snapshot:()=>current()&&!active?latest:null,
  reopen:()=>{
    if (!current() || active || playing() || document.querySelector('dialog[open]')) return false
    panel.dispatchEvent(new Event('pianist-close'))
    if (card.lang!==document.documentElement.lang) renderReport(el('coachShare')?.disabled)
    report.showModal()
    return true
  }}
document.addEventListener('coach-open',()=>{
  const notify=()=>panel.dispatchEvent(new Event('coach-question'))
  if (!panel.hasAttribute('src')) panel.addEventListener('pianist-ready',notify,{once:true})
  if (panel.hidden) el('pianistOpen').click()
  if (panel.contentDocument?.getElementById('message')) notify()
})

// A dedicated teaching window can propose settings but cannot start playback,
// read the report or invoke site actions. Replies use a single private port.
if (!document.documentElement.hasAttribute('data-release') && location.hash==='#practice' && window.opener) {
  const origin=teacherOrigin()
  const opener=window.opener
  function receive(event) {
    if (event.origin!==origin || event.source!==opener || event.data?.type!=='ht-lesson' ||
        event.ports.length!==1 || port) return
    const plan=event.data.plan
    try {validateData(planSchema,plan)} catch {return}
    if (plan.start>=plan.end) return
    window.removeEventListener('message',receive)
    port=event.ports[0]
    port.onmessage=({data})=>{
      if (data?.type!=='disconnect') return
      port?.close()
      port=null
      for (const dialog of document.querySelectorAll('.coachConsent[open]')) dialog.close()
      el('coachShare')?.remove()
    }
    window.opener=null
    const ask=document.createElement('dialog')
    ask.className='coachConsent'
    paragraph(ask,'strong',t('教学站的练习建议','Practice invitation'))
    paragraph(ask,'small',origin)
    paragraph(ask,'p',describePlan(plan,zh()))
    paragraph(ask,'p',t('成绩默认保留在本页。','Your results stay here unless you share them.'))
    button(ask,'coachReject',t('拒绝','Decline'),()=>ask.close()).autofocus=true
    const yes=button(ask,'coachAccept',t('查看设置','Review settings'),()=>{
      ask.close('accept')
      const result=planPractice(plan)
      port?.postMessage({type:result.ok?'setup':'busy'})
    })
    function ready(){yes.disabled=el('lessons').disabled}
    const observer=new MutationObserver(ready)
    observer.observe(el('lessons'),{attributeFilter:['disabled']})
    ready()
    ask.onclose=()=>{
      observer.disconnect()
      if(ask.returnValue!=='accept') {port?.postMessage({type:'declined'});port?.close();port=null}
      ask.remove()
    }
    document.body.append(ask)
    ask.showModal()
  }
  window.addEventListener('message',receive,{signal:invitation.signal})
  opener.postMessage({type:'ht-piano-ready'},origin)
}
