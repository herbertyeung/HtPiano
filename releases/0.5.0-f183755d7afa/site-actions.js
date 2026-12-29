import {aiEn} from './assistant-name.js'
import { instruments, publicReads, schema, trackInput } from './catalog.js'
import { validateData } from '/runtime/actions.js'
import {planSchema,isPassageError} from './practice.js'
import {readEdition,searchScores} from './score-library.js'

const speeds = [0.5,0.75,1,1.25,1.5]
const part={type:'array',maxItems:512,items:{type:'array',minItems:4,maxItems:4,items:{type:'number'}}}
// The runtime accepts a bounded schema subset without oneOf. Enforce the
// exclusive choice before review; legacy {notes} calls keep their exact shape.
const scoreInput={...schema({
  intro:{type:'string',maxLength:120,description:'For live playing, supply one short friendly sentence in the visitor’s language about what you will play. It is shown before the first note. No Markdown, no claim of success. Omit for silent drafts.'},
  live:schema({
    title:{type:'string',minLength:1,maxLength:64},action:{type:'string',enum:['play','extend']},
    bpm:{type:'number',minimum:30,maximum:240},bars:{type:'integer',minimum:1,maximum:48},
    beatsPerBar:{type:'integer',minimum:1,maximum:8},hand:{type:'string',enum:['both','left','right']},
    brief:{type:'string',minLength:1,maxLength:500,description:'Creative direction: mood, style, difficulty, rhythm. No copied music.'},
  }),
  original:schema({
    title:{type:'string',minLength:1,maxLength:64},
    action:{type:'string',enum:['play','draft','extend','extend_draft']},
    bpm:{type:'number',minimum:30,maximum:240},left:part,right:part,
  }),
  notes:{type:'array',minItems:1,maxItems:128,description:'Supplied notes or drills only. Absolute milliseconds, end by 30000 ms.',
    items:schema({
      midi:{type:'integer',minimum:36,maximum:95},
      startMs:{type:'integer',minimum:0,maximum:29960},
      durationMs:{type:'integer',minimum:40,maximum:30000},
      velocity:{type:'integer',minimum:1,maximum:127},
      hand:{type:'string',enum:['left','right']},
    })},
}),required:[]}
export const coaching={
  prepare_practice:['Open practice setup for a recording or a sample. The visitor starts it. For the current score or demonstrated passage use study_score instead.', '打开挑战设置，选择当前演奏或示例，由你开始练习',planSchema],
  get_practice_report:['Send just the latest challenge summary to your model provider', '仅将最近一次挑战的汇总发给模型服务'],
  practice_weak_section:['Start the guided loop for the latest weak passage', '慢练最近一次挑战的薄弱段'],
  retry_practice:['Retest with the original challenge settings','按原条件复测'],
}
// Transport effects and disclosure of data beyond ordinary tool receipts are independent.
const local={dataClass:'public',egress:'none',cost:'local',confirm:'none'}
const review={...local,dataClass:'private',confirm:'per-request'}
const summary={...review,dataClass:'aggregate',egress:'model'}
const scan={...local,egress:'model',cost:'model-call'}
const policies={
  list_tracks:local,list_instruments:local,get_player_state:local,get_current_harmony:local,
  play_track:local,play_score:local,play_edition:local,get_scores:local,
  pause_playback:local,resume_playback:local,stop_playback:local,set_instrument:local,
  set_playback_speed:local,summon_kunpeng:local,perform_part:local,study_score:local,
  start_recording:review,stop_recording:review,edit_expression:review,
  prepare_practice:review,practice_weak_section:review,retry_practice:review,
  get_study_result:summary,get_score_analysis:summary,get_practice_report:summary,
}
export function actionPolicy(name,mode) {
  if (!Object.hasOwn(policies,name)) throw Error('Missing piano action policy: '+name)
  if (name==='play_score' && mode==='compose') return {...scan,dataClass:'private'}
  if (mode==='scan' && (name==='play_edition' || name==='get_scores')) return scan
  return policies[name]
}
function failure(code,reason) {
  return {ok:false,code,reason,retryable:false}
}
function receiptFor(result) {
  return result?.ok===false && !result.code?{...result,code:'action_failed',retryable:false}:result
}
const writes = {
  play_track:['Library RECORDING playback only. Never for live playing or improvisation.', '播放曲库录音',trackInput],
  play_score:['Choose ONE: live to compose and play as you write, original only for silent drafts, notes for user notation/drills. Draft hands: [absolute quarter beat from zero, beats, MIDI 36–95, velocity 1–127][]; [] if unused. Release before restriking; max 10 keys; minimum 40 ms.','按谱演奏',scoreInput],
  play_edition:['Sight-read a score with live piano keystrokes, not a recording. Use the exact edition id from get_scores in this turn.',
    '演奏完整乐谱',schema({id:{type:'string',minLength:1,maxLength:64}})],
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
  if (name==='play_score') {
    if (args.live || args.original) return (zh?'原创 · ':'Original · ')+(args.live||args.original).title
    const end=Math.max(...args.notes.map(n=>n.startMs+n.durationMs))
    return (zh?'按谱演奏 · ':'Play score · ')+args.notes.length+(zh?' 个音 · ':' notes · ')+end/1000+' s'
  }
  if (Object.hasOwn(coaching,name)) return coaching[name][zh?1:0]
  const label = writes[name][zh?1:0]
  if (name === 'play_track') return (zh?'演奏《'+args.title+'》':'Play “'+args.title+'”')
  if (name === 'set_playback_speed') return label+' · '+args.speed+'×'
  if (name !== 'set_instrument') return label
  const hand = zh ? {left:'左手',right:'右手',both:'双手'}[args.hand] : args.hand
  return label+' · '+hand+' · '+instruments.find(i=>i.id===args.id)[zh?'zh':'name']
}

// Only the catalog credit belongs on the score, never the lookup query or book data.
function publication({title,english,edition,year,page,source}) {
  return Object.freeze({title,english,edition,year,page,source})
}

// The published piano owns playback, audio activation and unsaved-take protection.
// Use the exact controls it wired, so no second replay engine or key listener exists.
export function pianoActions(doc, review, receipt = ()=>{}) {
  const el = id => doc.getElementById(id)
  const transport=()=>el('pianistPanel')?.transport
  const has = cls => doc.body.classList.contains(cls)
  const demo = title => [...el('demoList').children].find(row=>row.title===title)
  function mode() {
    if (transport()) return transport().state().status
    if (has('practicing')) return 'practice'
    if (has('recording')) return 'recording'
    if (has('replaying')) return el('play').dataset.tip==='继续' ? 'paused':'playing'
    if (!el('record').hasAttribute('aria-pressed') || el('record').disabled) return 'busy'
    return 'idle'
  }
  function state() {
    if (transport()) return transport().state()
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
    const piano=transport()?.state()
    const privateReplay=piano && ['playing','paused'].includes(piano.status) && !piano.publicTitle
    if (privateReplay || el('pianistPanel')?.workspace?.state().pinned || panel.hidden || has('recording') || has('practicing'))
      return {ok:false,reason:'No public chord or notes on display.'}
    return {ok:true,display:panel.querySelector('strong').textContent, members:panel.querySelector('span').textContent}
  }
  function check(name,args) {
    if (!el('error').hidden) return 'The piano reported an error.'
    const status = mode()
    if (status==='practice' || status==='busy') return 'Piano is busy or in practice mode.'
    if (['play_track','start_recording'].includes(name) &&
        el('pianistPanel')?.hasUnsavedRecording?.()) return 'Save your recording first.'
    switch(name) {
      case 'play_edition':
        if (status!=='idle') return 'Stop the current session first.'
        if (!el('pianistPanel')?.prepareEdition) return 'The complete score player is unavailable.'
        break
      case 'play_score':
        if (status!=='idle') return 'Stop the current session first.'
        if (!el('pianistPanel')?.prepareNoteScore) return 'The local score player is unavailable.'
        break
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
  async function perform(name,args,signal,startScore) {
    const core=transport()
    let composition
    switch(name) {
      case 'play_edition':
      case 'play_score':
        if (args.original) {
          try {composition=await startScore(signal)}
          catch(e) {signal.throwIfAborted();return {ok:false,reason:e.message}}
          if (composition.status==='draft') return composition
        } else if (!await startScore(signal)) return {ok:false,reason:'Piano changed, load failed or visitor declined replacement.'}
        break
      case 'play_track':
        demo(args.title).querySelector('b').click()
        if (!await waitFor(()=>mode()!=='busy',signal,25000)) throw Error('Playback start not verified')
        if (mode()!=='playing') return {ok:false,reason:'Loading failed or the piano declined playback.'}
        break
      case 'resume_playback':
      case 'pause_playback': if (core) core.toggle(); else el('play').click(); break
      case 'stop_recording':
      case 'stop_playback': if (core) core.stop(); else el('stop').click(); break
      case 'start_recording': if (core) core.record(); else el('record').click(); break
      case 'set_playback_speed': if (core) core.speed(args.speed); else select('replaySpeed',args.speed); break
      case 'set_instrument':
        if (core?.instrument) {
          if (!await core.instrument(args.hand,args.id,signal))
            return {ok:false,reason:'Instrument download failed or the selection changed.'}
        } else {
          for (const h of ['left','right']) if (args.hand==='both'||args.hand===h) select(h,args.id)
        }
        break
      case 'summon_kunpeng':
        el('summon').click()
        return {ok:true,requested:'Kunpeng'}
    }
    if (name==='play_track'||name==='resume_playback'||startScore) {
      const start = startScore?0:Number(el('position').value)
      if (!await waitFor(()=>mode()==='playing' && (startScore && core?.livePosition?
          core.livePosition()>0:Number(el('position').value)>start),signal,5000))
        throw Error('No playback progress')
    }
    const result = state()
    const expected = {play_track:'playing',play_score:'playing',play_edition:'playing',pause_playback:'paused',resume_playback:'playing',
      stop_playback:'idle',start_recording:'recording',stop_recording:'idle'}[name]
    if (expected && result.status!==expected) return {ok:false,reason:'Piano did not enter the requested state.'}
    if ((name==='play_track' && result.publicTitle!==args.title) ||
        (name==='set_playback_speed' && result.speed!==args.speed) ||
        (name==='set_instrument' && ['left','right'].some(h=>(args.hand==='both'||args.hand===h) && result[h]!==args.id)))
      throw Error('Piano state changed')
    return {ok:true,...result,...composition}
  }
  let pending = false
  async function streamScore(edition,plan,signal) {
    let feed
    try {
      const panel=el('pianistPanel')
      feed=plan?await panel.beginComposition(plan,signal):await panel.beginSheet(edition.title,signal,publication(edition))
      const reading=AbortSignal.any([signal,feed.signal])
      const summary=plan?await window.pianistCompose(plan,reading,feed.bar):
        await window.pianistReadSheet(edition,reading,feed.append)
      reading.throwIfAborted()
      const timing=feed.finish()
      if(plan) return {...timing,...state()}
      return {ok:true,...state(),publicTitle:edition.title,editionId:edition.id,...summary,...timing}
    } catch(e) {
      const stopped=feed?.signal.aborted
      feed?.cancel()
      signal.throwIfAborted()
      if (stopped) return failure('stopped','Performance stopped.')
      return failure(e.name==='TimeoutError'?'timeout':'stream_failed',e.message)
    }
  }
  async function write(name,args,{requestId,signal,edition}) {
    validateData(writes[name][2] || schema(),args)
    if(name==='play_score' && [args.original,args.notes,args.live].filter(Boolean).length!==1)
      return {ok:false,reason:'Choose exactly one score format.'}
    if (pending) return {ok:false,reason:'Another action is pending.'}
    pending = true
    try {
      if (name==='play_track' && mode()==='idle' && !demo(args.title)) {
        refresh()
        await waitFor(()=>demo(args.title),signal,5500)
      }
      const reason = check(name,args)
      if (reason) {
        if (reason==='Stop the current session first.' && ['play_score','play_track','play_edition'].includes(name) &&
            transport()?.playbackId?.()!=null) return failure('playback_conflict',reason)
        return {ok:false,reason}
      }
      const before = JSON.stringify(state())
      let startScore
      if (name==='play_edition' && (!edition || args.id!==edition.id)) return failure('lookup_required','Search for the exact title first.')
      if (name==='play_edition' && !edition.book) {
        try {
          const notes=await readEdition(edition,signal)
          const seconds=(notes.reduce((end,n)=>Math.max(end,n.startMs+n.durationMs),0)+250)/1000
          edition={...edition,seconds,notes:notes.length}
          startScore=el('pianistPanel').prepareEdition(notes,edition.title,publication(edition))
        } catch (e) {
          signal.throwIfAborted()
          return {ok:false,reason:e.message}
        }
      }
      if (name==='play_score' && args.original) {
        const workspace=el('pianistPanel').workspace
        if(!workspace?.compose) return {ok:false,reason:'The composition workspace is unavailable.'}
        const revision=workspace.state().revision
        startScore=signal=>workspace.compose(args.original,signal,revision)
      } else if (name==='play_score' && args.notes) {
        try { startScore=el('pianistPanel').prepareNoteScore(args.notes) }
        catch(e) { return {ok:false,reason:e.message} }
      }
      if (!await review({name,args,requestId,signal,edition})) return failure('cancelled','Cancelled by visitor.')
      signal.throwIfAborted()
      if (check(name,args) || before!==JSON.stringify(state())) return failure('stale','Piano changed during review.')
      if (args.live || (name==='play_edition' && edition.book)) return await streamScore(edition,args.live,signal)
      const result=await perform(name,args,signal,startScore)
      if (result.ok && edition) return {...result,publicTitle:edition.title,editionId:edition.id,
        seconds:edition.seconds,notes:edition.notes,bars:edition.bars}
      return result
    } finally { pending = false }
  }
  return {state,harmony,refresh,write:async (name,args,ctx)=>{
    let result
    try { result = receiptFor(await write(name,args,ctx)); return result }
    finally { receipt(name,result,ctx.requestId,result?.code==='playback_conflict'?args:undefined) }
  }}
}

function registerWorkshop(actions) {
  // Like the transport, surface a local receipt even when the final model
  // response is delayed. A missing workshop report may fall back to Coach.
  function register({name,execute,...spec}) {
    actions.register({name,...spec,timeoutMs:90000,async execute(args,ctx) {
      const frame=window.frameElement,turn=window.pianistTurnSignal?.()
      if (!frame?.workspace || frame.hidden || !turn || turn.aborted) return {ok:false,reason:'No active piano.'}
      const signal=AbortSignal.any([ctx.signal,turn])
      const core=frame.workspace
      if (name==='get_study_result' && !core.report()) return {ok:false,reason:'No workshop challenge yet.'}
      if (['study_score','perform_part'].includes(name) &&
          !await window.pianistReview({name,args,...ctx,signal})) return {ok:false,reason:'Already requested or cancelled.'}
      if (signal.aborted || frame.hidden) return {ok:false,reason:'Cancelled.'}
      let result
      try { result=await execute(args,{...ctx,signal},core) }
      catch(e) {
        result=isPassageError(e)?failure(e.code,e.message):{ok:false,reason:e.message}
        if(e.code==='short_passage')result.minNoteMs=e.minNoteMs
      }
      result=receiptFor(result)
      if (!signal.aborted) window.pianistReceipt(name,result,ctx.requestId)
      return result
    }})
  }
  const passage={
    hand:{type:'string',enum:['left','right','both'],description:'Part to play, or the learner’s hand in practice.'},
    start:{type:'number',minimum:0,maximum:600,description:'Start in original score seconds.'},
    end:{type:'number',minimum:0,maximum:600,description:'End in original score seconds; 0 means through the end.'},
    speed:{type:'number',minimum:.25,maximum:1.5,description:'Tempo multiplier, e.g. 0.5 for half speed.'},
  }
  register({name:'perform_part',effect:'write',
    description:'Demonstrate part of the current score. The successful selection becomes the default passage and speed for study_score.',
    inputSchema:schema({...passage,loop:{type:'boolean'}}),
    execute:(args,{signal},core)=>core.play(args,signal)})
  register({name:'edit_expression',effect:'write',
    description:'Edit timing and dynamics of the current material only. Ratios: speed, velocity gain, gate (held fraction). Requires review.',
    inputSchema:schema({speed:{type:'number',minimum:.5,maximum:1.5},gain:{type:'number',minimum:.25,maximum:1.5},
      gate:{type:'number',minimum:.5,maximum:1}}),
    execute:async(args,ctx,core)=>{
      if(!core.state().notes) return {ok:false,reason:'No current score.'}
      const revision=core.state().revision
      if(!await window.pianistReview({name:'edit_expression',args,...ctx}) || window.frameElement.hidden ||
         ctx.signal.aborted || core.state().revision!==revision) return failure('edit_withheld','Edit cancelled or score changed.')
      return core.adjust(args)
    }})
  register({name:'study_score',effect:'write',
    description:'Start practice on the current score. Each omitted start/end/speed inherits the previous demonstration or study (get_player_state.scorePractice). 入门测评 = challenge with easy difficulty. Use the returned settings, not guesses.',
    inputSchema:{...schema({...passage,
      mode:{type:'string',enum:['beginner','learn','follow','challenge','duet','weak','retry'],
        description:'challenge = scored test, learn = wait for keys, follow = unscored, duet = play the other hand. beginner ONLY for a separate middle C drill with no score. weak and retry use the original assessment.'},
      level:{type:'string',enum:['easy','normal','hard'],description:'Difficulty. 入门 / beginner-level = easy, not a change of score.'}
    }),required:['mode','hand','level']},
    execute:({mode,hand,level,start,end,speed},{signal},core)=>{
      if (mode==='weak'||mode==='retry') return core[mode](signal)
      const state=core.state()
      if (mode==='beginner') {
        if (state.notes) return failure('score_active','Score preserved. Use challenge with level easy for a beginner assessment on this score.')
        return core.beginner(signal)
      }
      const last=state.last
      return core.study({mode,hand,level,loop:false,start:start??last.start,end:end??last.end,speed:speed??last.speed},signal)
    }})
  register({name:'get_study_result',effect:'read',
    description:'Review latest workshop challenge or duet with consent. Includes one correction with actual key mapping.',
    inputSchema:schema(),execute:async(_,ctx,core)=>{
      const result=core.report()
      if(!await window.pianistReview({name:'get_study_result',args:{},snapshot:result,...ctx}) ||
        ctx.signal.aborted || window.frameElement.hidden || result!==core.report()) return failure('withheld','Result withheld.')
      return {ok:true,...result}
    }})
  register({name:'get_score_analysis',effect:'read',
    description:'Request a local summary of score harmony, intervals, possible keys and onset spacing; no raw notes.',
    inputSchema:schema(),execute:async(_,ctx,core)=>{
      if(!core.state().notes) return {ok:false,reason:'No active score.'}
      const revision=core.state().revision
      const result=core.analyze()
      if(!await window.pianistReview({name:'get_score_analysis',args:{},snapshot:result,...ctx}) ||
         revision!==core.state().revision || ctx.signal.aborted || window.frameElement.hidden) return failure('withheld','Summary withheld.')
      return {ok:true,...result}
    }})
}

export function registerActions(registry) {
  const actions={register(spec) {
    actionPolicy(spec.name)
    registry.register({...spec,execute:async(args,ctx)=>receiptFor(await spec.execute(args,ctx))})
  }}
  const player = pianoActions(window.parent.document,window.pianistReview,window.pianistReceipt)
  publicReads(actions)
  registerWorkshop(actions)
  // Scope approved catalog identifiers to the active turn, never to chat history.
  const found=new WeakMap()
  actions.register({name:'get_scores',effect:'read',
    description:'Find complete playable scores by exact Chinese or English title, including scanned historical songbook indexes. Query with the bare title.',
    inputSchema:schema({title:{type:'string',minLength:1,maxLength:180}}),
    execute:async({title},ctx)=>{
      const turn=window.pianistTurnSignal?.()
      if (!turn || turn.aborted) return {ok:false,reason:'No active piano request.'}
      const {matches,allowed}=await searchScores(title,AbortSignal.any([ctx.signal,turn]),window.pianistFindSheet)
      found.set(turn,allowed)
      return {ok:true,matches}
    }})
  for (const [name,description,execute] of [
    ['get_player_state',`Read scorePractice (null without an active score, otherwise hand, speed and public score range in source seconds), piano mode, public track, instruments, mute, playback speed, actual Num1 pitch (the number pad and arrows transpose together; Q defaults to C; each hand has independent temporary accidentals. Use pitchShortcuts and actual practice hints) and openSheet page status. Never claim to see notes. Use Read current sheet in ${aiEn} for private image/PDF consent.`,()=>{
      const page=window.frameElement?.currentSheet?.info()
      return {ok:true,...player.state(),num1Pitch:window.frameElement?.transport?.num1Pitch?.()??null,
        scorePractice:window.frameElement?.workspace?.practiceSettings?.()??null,
        pitchShortcuts:window.frameElement?.transport?.pitchShortcuts?.()??null,openSheet:page?{page:page.page,pages:page.pages,format:page.format}:null}
    }],
    ['get_current_harmony','Read the currently displayed chord or pitch labels if visible.',player.harmony],
  ]) actions.register({name,description,effect:'read',inputSchema:schema(),execute})
  for (const [name,[description,,inputSchema=schema()]] of Object.entries(writes)) {
    const policy=actionPolicy(name).confirm==='none'?' Executes directly. Only call on explicit request.':' Requires visitor approval.'
    // Keep the older full-score API for local callers, but only offer the
    // bar stream for new live performances and the array format for drafts.
    const modelSchema=name==='play_score'?structuredClone(inputSchema):inputSchema
    if(name==='play_score') modelSchema.properties.original.properties.action.enum=['draft','extend_draft']
    actions.register({name,description:description+policy,inputSchema:modelSchema,effect:'write',
      timeoutMs:name==='play_score'||name==='play_edition'?270000:90000,execute:(args,ctx)=>{
        if (name!=='play_score' && name!=='play_edition') return player.write(name,args,ctx)
        const turn=window.pianistTurnSignal?.()
        if (!turn || turn.aborted) return {ok:false,reason:'No active piano request.'}
        const edition=name==='play_edition'?found.get(turn)?.get(args.id):undefined
        return player.write(name,args,{...ctx,edition,signal:AbortSignal.any([ctx.signal,turn])})
      }})
  }
  for (const [name,[description,,inputSchema=schema()]] of Object.entries(coaching)) {
    actions.register({name,description:description+'. Requires confirmation.',inputSchema,
      effect:name==='get_practice_report'?'read':'write',timeoutMs:90000,
      async execute(args,ctx) {
        const coach=window.parent.htCoach
        const snapshot=coach?.snapshot()
        let result
        try {
          if (!coach) return result={ok:false,reason:'Coach unavailable.'}
          if (name!=='prepare_practice' && !snapshot) return result={ok:false,reason:'Finish a challenge first.'}
          if (name==='practice_weak_section'&&!snapshot.weak) return result={ok:false,reason:'No weak passage.'}
          if (name==='prepare_practice' && args.end<=args.start) return result={ok:false,reason:'Choose a nonempty interval.'}
          const consent=await window.pianistReview({name,args,...ctx,snapshot})
          if (!consent || ctx.signal.aborted || snapshot!==coach.snapshot())
            return result=failure('withheld','Cancelled or practice changed.')
          return result=coach.practiceAction(name,args)
        } finally { window.pianistReceipt(name,receiptFor(result),ctx.requestId) }
      }})
  }
}
