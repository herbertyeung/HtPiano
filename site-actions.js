import { instruments, publicReads, schema, trackInput } from './catalog.js'
import { validateData } from './runtime/actions.js'

const speeds = [0.5,0.75,1,1.25,1.5]
const writes = {
  play_track:['Play a public performance now. Use its exact title.', '演奏曲目',trackInput],
  pause_playback:['Pause playback', '暂停演奏'],
  resume_playback:['Resume paused playback', '继续演奏'],
  stop_playback:['Stop playback', '停止演奏'],
  set_instrument:['Set the live instrument or override the current playback voice', '切换音色',
    schema({hand:{type:'string',enum:['left','right','both']}, id:{type:'integer',enum:instruments.map(i=>i.id)}})],
  set_playback_speed:['Set the playback speed multiplier', '调整演奏速度',schema({speed:{type:'number',enum:speeds}})],
  start_recording:['Start a local recording of piano keys only', '开始本地琴键录制'],
  stop_recording:['Finish recording without saving or uploading', '结束录制，暂不保存或上传'],
  summon_kunpeng:['Summon Kunpeng in the current scene', '召唤鲲鹏'],
}

export function describe(name,args,zh) {
  const label = writes[name][zh?1:0]
  if (name === 'play_track') return (zh?'演奏《'+args.title+'》':'Play “'+args.title+'”')
  if (name === 'set_playback_speed') return label+' · '+args.speed+'×'
  if (name !== 'set_instrument') return label
  const hand = zh ? {left:'左手',right:'右手',both:'双手'}[args.hand] : args.hand
  return label+' · '+hand+' · '+instruments.find(i=>i.id===args.id)[zh?'zh':'name']
}

// The published piano owns playback, audio activation and unsaved-take protection.
// Use the exact controls it wired, so no second replay engine or key listener exists.
export function pianoActions(doc, review, receipt = ()=>{}) {
  const el = id => doc.getElementById(id)
  const has = cls => doc.body.classList.contains(cls)
  const demo = title => [...el('demoList').children].find(row=>row.title===title)
  function mode() {
    if (has('practicing')) return 'practice'
    if (has('recording')) return 'recording'
    if (has('replaying')) return el('play').dataset.tip==='继续' ? 'paused':'playing'
    if (!el('record').hasAttribute('aria-pressed') || el('record').disabled) return 'busy'
    return 'idle'
  }
  function state() {
    const status = mode()
    const active = ['playing','paused'].includes(status)
    const current=el('takeName').textContent.split(' · ').at(-1)
    const title = active && [...el('demoList').children].find(row=>current===row.title+'.htkeys')?.title
    return {status, publicTitle:title || null, left:Number(el('left').value), right:Number(el('right').value),
      speed:active ? Number.parseFloat(el('replaySpeed').selectedOptions[0].textContent) : null,
      muted:Number(el('volume').value)===0}
  }
  function harmony() {
    const panel = el('playing')
    if (panel.hidden || has('recording')) return {ok:false,reason:'No public chord or notes on display.'}
    return {ok:true,display:panel.querySelector('strong').textContent, members:panel.querySelector('span').textContent}
  }
  function check(name,args) {
    if (!el('error').hidden) return 'The piano reported an error.'
    const status = mode()
    if (status==='practice' || status==='busy') return 'Piano is busy or in practice mode.'
    switch(name) {
      case 'play_track':
        if (status!=='idle' || el('examples').disabled) return 'Stop the current session first.'
        if (!demo(args.title)) return 'Track is unavailable in the current piano menu. Refresh the library.'
        break
      case 'start_recording': if (status!=='idle') return 'Piano must be idle.'; break
      case 'stop_recording': if (status!=='recording') return 'No recording in progress.'; break
      case 'pause_playback': if (status!=='playing') return 'Nothing is playing.'; break
      case 'resume_playback': if (status!=='paused') return 'Playback is not paused.'; break
      case 'set_playback_speed':
      case 'stop_playback': if (!['playing','paused'].includes(status)) return 'No playback in progress.'; break
      case 'set_instrument':
        if (status==='recording') return 'Finish recording first.'
        if (!['left','right'].every(h=>!el(h).disabled && [...el(h).options].some(o=>Number(o.value)===args.id)))
          return 'Instrument unavailable.'
        break
      case 'summon_kunpeng':
        if (el('summon').disabled || !el('kunpeng').checked || doc.querySelector('[data-scene="4"][aria-pressed="true"]'))
          return 'Kunpeng is off or the winter scene is selected.'
        break
    }
  }
  // Refresh via the menu's native beforetoggle handler without moving focus.
  function refresh() {
    const menu = el('exampleMenu')
    if (mode()==='idle' && menu.showPopover && !menu.matches(':popover-open')) {
      menu.showPopover()
      menu.hidePopover()
    }
  }
  async function waitFor(predicate, signal, ms) {
    const end = performance.now()+ms
    while (performance.now()<end) {
      signal.throwIfAborted()
      if (predicate()) return true
      await new Promise(resolve=>setTimeout(resolve,70))
    }
    return false
  }
  function select(id,value) {
    const control = el(id)
    const option = [...control.options].find(o=>Number(o.value)===value)
    if (!option) throw Error('Option unavailable')
    control.value=option.value
    control.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}))
  }
  async function perform(name,args,signal) {
    switch(name) {
      case 'play_track':
        demo(args.title).querySelector('b').click()
        if (!await waitFor(()=>mode()!=='busy',signal,25000)) throw Error('Playback start not verified')
        if (mode()!=='playing') return {ok:false,reason:'Loading failed or the piano declined playback.'}
        break
      case 'resume_playback':
      case 'pause_playback': el('play').click(); break
      case 'stop_recording':
      case 'stop_playback': el('stop').click(); break
      case 'start_recording': el('record').click(); break
      case 'set_playback_speed': select('replaySpeed',args.speed); break
      case 'set_instrument':
        for (const h of ['left','right']) if (args.hand==='both'||args.hand===h) select(h,args.id)
        break
      case 'summon_kunpeng':
        el('summon').click()
        return {ok:true,requested:'Kunpeng'}
    }
    if (name==='play_track'||name==='resume_playback') {
      const start = Number(el('position').value)
      if (!await waitFor(()=>mode()==='playing' && Number(el('position').value)>start,signal,5000))
        throw Error('No playback progress')
    }
    const result = state()
    const expected = {play_track:'playing',pause_playback:'paused',resume_playback:'playing',
      stop_playback:'idle',start_recording:'recording',stop_recording:'idle'}[name]
    if (expected && result.status!==expected) return {ok:false,reason:'Piano did not enter the requested state.'}
    if ((name==='play_track' && result.publicTitle!==args.title) ||
        (name==='set_playback_speed' && result.speed!==args.speed) ||
        (name==='set_instrument' && ['left','right'].some(h=>(args.hand==='both'||args.hand===h) && result[h]!==args.id)))
      throw Error('Piano state changed')
    return {ok:true,...result}
  }
  let pending = false
  async function write(name,args,{requestId,signal}) {
    validateData(writes[name][2] || schema(),args)
    if (pending) return {ok:false,reason:'Another action is pending.'}
    pending = true
    try {
      if (name==='play_track' && mode()==='idle' && !demo(args.title)) {
        refresh()
        await waitFor(()=>demo(args.title),signal,5500)
      }
      const reason = check(name,args)
      if (reason) return {ok:false,reason}
      const before = JSON.stringify(state())
      if (!await review({name,args,requestId,signal})) return {ok:false,reason:'Cancelled by visitor.'}
      signal.throwIfAborted()
      if (check(name,args) || before!==JSON.stringify(state())) return {ok:false,reason:'Piano changed during review.'}
      return await perform(name,args,signal)
    } finally { pending = false }
  }
  return {state,harmony,refresh,write:async (name,args,ctx)=>{
    let result
    try { result = await write(name,args,ctx); return result }
    finally { receipt(name,result,ctx.requestId) }
  }}
}

export function registerActions(actions) {
  const player = pianoActions(window.parent.document,window.pianistReview,window.pianistReceipt)
  publicReads(actions)
  for (const [name,description,execute] of [
    ['get_player_state','Read piano mode, public track, instruments, mute and playback speed.',()=>({ok:true,...player.state()})],
    ['get_current_harmony','Read the currently displayed chord or pitch labels if visible.',player.harmony],
  ]) actions.register({name,description,effect:'read',inputSchema:schema(),execute})
  for (const [name,[description,,inputSchema=schema()]] of Object.entries(writes)) {
    actions.register({name,description:description+'. Call only when the visitor asks. Requires confirmation.',inputSchema,effect:'write',
      timeoutMs:90000,execute:(args,ctx)=>player.write(name,args,ctx)})
  }
}
