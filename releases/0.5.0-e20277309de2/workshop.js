import {aiZh,aiEn} from './assistant-name.js'
import {inlineChoice} from './inline-choice.js'
import {practiceError,isPassageError,stepEndTime,clampEndTime} from './practice.js'
const el=id=>document.getElementById(id)
const panel=window.frameElement
const full={hand:'both',start:0,end:0,speed:1,loop:false}
const t=(cn,en)=>document.documentElement.lang.startsWith('zh')?cn:en
const api=()=>panel?.workspace
const selection=id=>el(id).querySelector('[aria-pressed=true]').value
function select(id,value){
  for (const button of el(id).querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.value===value))
}
function status(value,rangeError=false){
  const output=!el('exports').hidden?el('exportStatus'):el('workshop').hidden?el('cardStatus'):el('workStatus')
  output.toggleAttribute('data-range-error',rangeError)
  output.textContent=value
  if(value)output.scrollIntoView({block:'nearest'})
}
function clearRangeError(){
  const output=el('workStatus')
  if(!output.hasAttribute('data-range-error'))return
  output.removeAttribute('data-range-error')
  output.textContent=''
}
function readNote() {
  const n=api()?.note(el('workIndex').valueAsNumber-1)
  for (const [field,prop] of Object.entries({Midi:'midi',Start:'startMs',Length:'durationMs',Velocity:'velocity',Side:'hand'}))
    el('work'+field).value=n?.[prop]??''
}
export function download(core,format) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([core.export(format)],{type:format==='json'?'application/json':'application/octet-stream'}))
  const title=core.state().title.replace(/[\\/:*?"<>|]/g,'_')
  link.download=t(aiZh,aiEn)+(title?' - '+title:'')+'.'+format
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  return link.download
}
async function discard(core) {
  const {revision,canUndo,title}=core.state()
  if (!canUndo && !title) return true
  return await inlineChoice(el('workDiscard'),AbortSignal.timeout(30000)) && revision===core.state().revision
}
function passage(){
  return {hand:selection('workHand'),speed:Number(selection('workSpeed')),loop:el('workLoop').checked,
    start:el('workFrom').valueAsNumber,end:el('workTo').valueAsNumber}
}
function rangeInfo(){
  const {start,end,loop}=passage()
  const length=start||end?`${start||0}–${end||t('曲末','end')} s`:t('全曲','Full score')
  el('rangeInfo').textContent=length+(loop?t(' · 循环',' · Loop'):'')
}
function limitEnd(){
  const end=el('workTo')
  if(end.validity.rangeOverflow)end.value=String(clampEndTime(end.valueAsNumber,Number(end.max)))
  end.step='0.1'
  // Exact score endings and manually entered milliseconds can be off-grid.
  if(end.validity.stepMismatch)end.step='any'
}
function updatePlan(){
  const mode=selection('workMode')
  const duet=mode==='duet'
  el('workHand').querySelector('[value=both]').disabled=duet
  if(duet && selection('workHand')==='both')select('workHand','right')
  el('difficulty').hidden=!duet && mode!=='challenge'
  el('modeHelp').textContent={
    learn:t('按对提示键，再继续下一个音。','Play the highlighted keys to advance.'),
    follow:t('音符落到金线时跟弹，不计分。','Play at the gold line, without scoring.'),
    challenge:t('按提示弹奏，结束后查看练习报告。','Play along and review your score afterwards.'),
    duet:t(`选择你弹的手，${aiZh}弹另一只手。`,`Select your hand. ${aiEn} plays the other part.`)
  }[mode]
  const label=el('workMode').querySelector('[aria-pressed=true]').textContent
  el('workStartPractice').textContent=t('开始','Start ')+label
  rangeInfo()
}
function showSource(node,publication){
  node.replaceChildren()
  node.hidden=!publication?.edition
  if(node.hidden)return
  const {edition,year,page,source}=publication
  const credit=[edition]
  if(year && !edition.includes(String(year)))credit.push(year)
  if(page)credit.push(t('第 '+page+' 页','p. '+page))
  const text=credit.join(' · ')
  node.append(t('谱源：','Source: '))
  // Other editions still show their citation, but only the reviewed archives get a link.
  if(!/^https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:|archive\.org\/details\/)/.test(source)){
    node.append(text)
    return
  }
  const link=document.createElement('a')
  link.href=source
  link.target='_blank'
  link.rel='noopener noreferrer'
  link.textContent=text
  node.append(link)
}
function update() {
  const info=api()?.state()
  const ready=!!info?.notes
  const picker=el('workScores')
  const scores=api()?.scoreOptions()||[]
  picker.hidden=scores.length<2
  picker.setAttribute('aria-label',t('切换乐谱','Switch score'))
  const names=scores.map(({title,publication})=>publication?.title
    ? t(publication.title,publication.english||publication.title)
    : title||t('本地乐谱','Local score'))
  // Compare the names the visitor sees, not the internal title reserved for originals.
  const labels=names.map((name,i)=>{
    if(names.indexOf(name)===names.lastIndexOf(name))return name
    const {publication,version}=scores[i]
    const suffix=publication?.year || (version && 'V'+version)
    return suffix?name+' · '+suffix:name
  })
  picker.replaceChildren(...labels.map((label,i)=>new Option(label,String(i-1))))
  for(const id of ['cardSource','workSource'])showSource(el(id),scores[0]?.publication)
  el('workUndo').disabled=!info?.canUndo
  el('workIndex').max=String(info?.notes||1)
  el('workTo').max=String(info?.seconds||0)
  limitEnd()
  el('workPlan').hidden=el('workEdit').hidden=el('activeScore').hidden=!ready
  el('workClear').hidden=!ready
  el('workBegin').hidden=ready
  el('beginner').hidden=!!info?.pinned
  if(ready){
    const name=labels[0]
    const hand=info.left&&info.right?t('双手','Both hands'):info.right?t('右手','Right hand'):t('左手','Left hand')
    el('cardName').textContent=name
    el('cardInfo').textContent=hand+' · '+info.notes+t(' 音',' notes')+' · '+Number(info.seconds.toFixed(2))+' s'
    el('cardRight').hidden=el('cardDuet').hidden=!info.left||!info.right
    el('workSummary').textContent=(picker.hidden?name+' · ':'')+info.notes+t(' 音 · 左 ',' notes · L ')+info.left+t(' / 右 ',' / R ')+info.right+' · '+info.seconds+' s'
  }else{
    el('cardName').textContent=el('cardInfo').textContent=''
    el('workSummary').textContent=t(`导入曲谱或先让 ${aiZh}现场演奏。`,`Import a score or ask ${aiEn} to perform first.`)
  }
  updatePlan()
}
// Apply a committed lesson once. Reopening the workshop or translating it must
// leave the visitor's edits for the next lesson alone.
function applyStudy({hand,speed,mode,level,start,end,loop}){
  const speeds=el('workSpeed')
  speeds.querySelector('[data-custom-speed]')?.remove()
  // The model and the piano's tempo controls support more than the six presets.
  if(!Array.from(speeds.querySelectorAll('button')).some(b=>Number(b.value)===speed)){
    const button=document.createElement('button')
    button.type='button'
    button.dataset.customSpeed=''
    button.value=String(speed)
    button.textContent=speed+'×'
    speeds.append(button)
  }
  select('workSpeed',String(speed))
  select('workMode',mode)
  select('workHand',hand)
  el('workLevel').value=level
  const from=el('workFrom')
  from.value=String(start)
  from.step=Number.isInteger(start*10)?'0.1':'0.001'
  el('workTo').value=String(end)
  el('workLoop').checked=loop
  clearRangeError()
  if(!api()?.report()){
    el('workWeak').hidden=el('workRetry').hidden=true
    el('workStatus').textContent=''
  }
  update()
}
function clearView(){
  if (!el('workDiscard').hidden) el('workDiscard').querySelector('button[value=no]').click()
  el('workIndex').value='1'
  readNote()
  el('cardStatus').textContent=''
  applyStudy({...full,mode:'learn',level:'easy'})
}
function bind(id,action) {
  const button=el(id)
  button.onclick=async()=>{
    if(!api())return status(t('钢琴初始化中','Piano is loading'))
    if(button.getAttribute('aria-busy')==='true')return
    button.setAttribute('aria-busy','true')
    try {await action(api())}catch(e){
      status(practiceError(e,t),isPassageError(e))
    }
    finally{button.removeAttribute('aria-busy')}
  }
}
export function mountWorkshop(open) {
  if (!panel) return
  function workshop(){
    open('workshop')
    el('workEdit').open=false
    update()
  }
  el('cardPractice').onclick=el('openWorkshop').onclick=workshop
  el('cardMore').onclick=()=>{
    workshop()
    readNote()
    el('workEdit').open=true
    el('workAnalyze').scrollIntoView({block:'start'})
  }
  for(const [id,control] of [['beginner','workBegin'],['importScore','workImport'],['useTake','workTake']]){
    el(id).onclick=()=>{workshop();el(control).click()}
  }
  for(const id of ['workHand','workSpeed','workMode']){
    el(id).onclick=e=>{
      const b=e.target.closest('button')
      if(b){select(id,b.value);clearRangeError();updatePlan()}
    }
  }
  el('workRange').oninput=e=>{
    if(e.target.id!=='workLoop')clearRangeError()
    rangeInfo()
  }
  const end=el('workTo')
  let spinnerFrom
  end.onkeydown=e=>{
    spinnerFrom=undefined
    if(e.key!=='ArrowUp' && e.key!=='ArrowDown')return
    e.preventDefault()
    end.value=String(stepEndTime(Number(end.value),e.key==='ArrowUp'?1:-1,Number(end.max)))
    limitEnd()
    clearRangeError()
    rangeInfo()
  }
  // Native number spinners report a changed value, not an arrow. Use a
  // step fine enough for the typed value and score, then compare raw seconds.
  end.onpointerdown=e=>{
    if(e.button!==0)return
    spinnerFrom=Number(end.value)
    const [mantissa,exponent=0]=String(spinnerFrom).split('e')
    const places=(mantissa.split('.')[1]?.length||0)-Number(exponent)
    end.step='1e-'+Math.max(3,places)
  }
  end.oninput=()=>{
    if(spinnerFrom===undefined || !Number.isFinite(end.valueAsNumber))return
    const direction=Math.sign(end.valueAsNumber-spinnerFrom)
    if(!direction)return
    spinnerFrom=stepEndTime(spinnerFrom,direction,Number(end.max))
    end.value=String(spinnerFrom)
  }
  end.onpointerup=end.onpointercancel=end.onchange=end.onblur=()=>{
    spinnerFrom=undefined
    limitEnd()
    rangeInfo()
  }
  panel.addEventListener('workspace-change',clearView)
  panel.addEventListener('acoustic-study-cleared',()=>{
    el('workWeak').hidden=el('workRetry').hidden=true
    el('workStatus').textContent=''
  })
  panel.addEventListener('workspace-study',event=>applyStudy(event.detail))
  panel.addEventListener('workspace-ready',update)
  panel.addEventListener('workspace-result',()=>{
    const r=api().report()
    if (panel.hidden) parent.document.getElementById('pianistOpen').click()
    workshop()
    el('workWeak').hidden=!r?.weak
    el('workRetry').hidden=false
    const c=r?.correction
    const feedback=c?'\n'+c.grade+' · '+c.note+' '+(c.label||'')+' · '+c.atMs+' ms'+
      (c.offsetMs===null?'':' · '+c.offsetMs+' ms')+
      (c.nearbyExtra?t('，附近多弹了 ',', extra note nearby: ')+c.nearbyExtra:''):''
    status(r?r.score+'/100 · '+t('漏音 ','Miss ')+r.miss+t(' · 多按 ',' · Extra ')+r.extra+feedback+
      (r.weak?'\n'+t('建议慢练 ','Slow practice: ')+r.weak.join('–')+' s':''):
      t('已完成。下一步可以跟弹或做测评。','Completed. Try Follow or Challenge next.'))
  })
  new MutationObserver(update).observe(document.documentElement,{attributeFilter:['lang']})
  // The native toggle event is queued after opening. Populate synchronously
  // so that a fast edit is never replaced by the previously saved value.
  const editor=el('workEdit')
  editor.querySelector('summary').addEventListener('click',()=>{
    if(!editor.open)readNote()
  })
  el('workIndex').oninput=readNote
  el('workScores').onchange=e=>{
    try {api().switchScore(Number(e.target.value))}
    catch(error) {update();status(error.message)}
  }
  bind('workChange',core=>{
    const index=el('workIndex').valueAsNumber
    core.change(index-1,{midi:el('workMidi').valueAsNumber,startMs:el('workStart').valueAsNumber,
      durationMs:el('workLength').valueAsNumber,velocity:el('workVelocity').valueAsNumber,hand:el('workSide').value})
    el('workIndex').value=index
    readNote()
    status(t('音符已修改。','Note updated.'))
  })
  bind('workUndo',core=>core.undo())
  let exportRevision
  bind('cardExport',core=>{
    exportRevision=core.state().revision
    el('exportName').textContent=el('cardName').textContent
    el('exportStatus').textContent=''
    open('exports')
  })
  for(const [id,format] of Object.entries({workJson:'json',workExport:'htkeys',exportNotes:'json',exportKeys:'htkeys'})){
    bind(id,core=>{
      if(!el('exports').hidden && core.state().revision!==exportRevision)
        throw Error(t('乐谱已改变，请返回后再导出。','Score changed. Go back and export again.'))
      const file=download(core,format)
      status(t('已请求本地下载：','Download requested: ')+file)
    })
  }
  el('workFile').onchange=async e=>{
    const file=e.target.files?.[0]
    e.target.value=''
    if(!file || !api())return
    try{if(await discard(api()))await api().import(file)}catch(error){status(error.message)}
  }
  bind('workImport',()=>el('workFile').click())
  bind('workTake',async core=>{if(await discard(core))core.useTake()})
  bind('workClear',async core=>{if(await discard(core))core.clear()})
  const signal=()=>AbortSignal.timeout(15000)
  for(const id of ['workPlay','cardPlay','cardRight'])bind(id,async core=>{
    const options=id==='workPlay'?passage():{...full,hand:id==='cardRight'?'right':'both'}
    await core.play(options,signal())
    clearRangeError()
    el('cardStatus').textContent=''
  })
  bind('workStop',()=>{
    if (['playing','paused'].includes(panel.transport.state().status)) panel.transport.stop()
  })
  bind('workBegin',core=>core.beginner(signal()))
  bind('workWeak',core=>core.weak(signal()))
  bind('workRetry',core=>core.retry(signal()))
  bind('workStartPractice',core=>core.study({...passage(),mode:selection('workMode'),level:el('workLevel').value},signal()))
  bind('cardLearn',core=>core.study({...full,mode:'learn',hand:core.state().right?'right':'left',speed:.5,level:'easy'},signal()))
  bind('cardDuet',core=>core.study({...full,mode:'duet',hand:'right',level:'easy'},signal()))
  bind('workAnalyze',core=>{
    const a=core.analyze()
    status([t('首个和弦','Opening chord')+': '+(a.firstChord||'—'),
      t('音程（半音）','Intervals (semitones)')+': '+(a.intervals.join(', ')||'—'),
      t('可能的调性','Compatible keys')+': '+(a.compatibleKeys.join('; ')||t('证据不足','uncertain')),
      t('起音间隔中位数','Median onset gap')+': '+(a.medianGapMs===null?'—':a.medianGapMs+' ms')].join('\n'))
  })
  update()
}
