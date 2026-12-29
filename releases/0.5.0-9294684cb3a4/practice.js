import {schema} from './catalog.js'

// Work in source seconds, keeping sub-millisecond input until the user steps.
export function clampEndTime(value,seconds){
  return Math.min(seconds,Math.max(0,value))
}
export function stepEndTime(value,direction,seconds){
  const tenths=value*10
  const next=direction>0?Math.floor(tenths)+1:Math.ceil(tenths)-1
  return clampEndTime(next/10,seconds)
}

// Local exceptions and tool receipts use the same practice vocabulary.
export const isPassageError=error=>['invalid_range','empty_passage','short_passage'].includes(error?.code)
export function practiceError(error,t){
  const reason=error?.reason||error?.message
  switch(error?.code){
    case 'invalid_range':return t('请检查起点和结束时间。结束时间须晚于起点，填 0 表示弹到曲末。',reason)
    case 'empty_passage':return t('所选声部在这段时间内没有音符。请调整声部或起止时间。',reason)
    case 'short_passage':return t('所选片段过短，或边界处的音符不足 '+error.minNoteMs+' 毫秒。请调整起止时间。',reason)
    default:return reason
  }
}

export const planSchema=schema({
  hand:{type:'string',enum:['left','right','both']},
  speed:{type:'number',enum:[0.25,0.5,0.75,1,1.25]},
  start:{type:'number',minimum:0,maximum:3600,description:'Start in seconds of the original performance.'},
  end:{type:'number',minimum:0.1,maximum:3600,description:'Exclusive end in seconds, after start.'},
})
export const firstLesson={hand:'right',speed:0.75,start:0,end:8}

export function describePlan(plan,zh) {
  const hand=zh?{left:'左手',right:'右手',both:'双手'}[plan.hand]:plan.hand+' '+(plan.hand==='both'?'hands':'hand')
  return hand+' · '+plan.start+'–'+plan.end+' s · '+plan.speed+'×'
}

// This is the complete transport format. Never include a filename, the raw
// judgment log, a take, a profile or a model message in a shared report.
export function summary(value) {
  const {score,miss,extra,early,late,hits,accuracy,timing,rhythm,duration,chords,hand,speed,start,end,level,weak,delta}=value
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=200000
  const percent=n=>count(n)&&n<=100
  if (!percent(score) || ![miss,extra,early,late,hits].every(count) || hits+miss===0 ||
      early+late>hits || ![accuracy,timing,rhythm,duration,chords].every(n=>n===null||percent(n)) ||
      !['left','right','both'].includes(hand) || !['easy','normal','hard'].includes(level) ||
      !planSchema.properties.speed.enum.includes(speed) || !Number.isFinite(start) || !Number.isFinite(end) ||
      start<0 || end<=start || end>3600 || (weak!==null && (!Array.isArray(weak) || weak.length!==2 ||
        !weak.every(Number.isFinite) || weak[0]<start-.001 || weak[1]>end+.001 || weak[0]>=weak[1])) ||
      (delta!==null && (!Number.isInteger(delta)||!percent(score-delta)))) throw Error('Invalid practice report')
  return {score,miss,extra,early,late,hits,accuracy,timing,rhythm,duration,chords,hand,speed,start,end,level,
    weak:weak?[weak[0],weak[1]]:null,delta}
}

export function insight(r,zh) {
  if (!r.hits) return zh?'没有命中目标音。先跟着提示慢练，确认音区和按键。':'No target hits yet. Check the keyboard range and follow the guided notes first.'
  if (r.extra>r.miss) return zh?'先减少多按的音。慢练时，每次只按提示亮起的键。':'Extra notes stand out. At slow speed, play only the highlighted keys.'
  if (r.miss) return zh?'先把漏音补齐。慢练会停下来等你按对，再按原速复测。':'Work on missed notes first. The guided loop waits for the right keys. Retest at the original speed.'
  if (r.early!==r.late) return r.early>r.late ?
    (zh?'偏早更多，等音符到判定线再弹。':'More strikes were early. Wait for the notes to reach the line.') :
    (zh?'偏晚更多，提前看下一组音符。':'More strikes were late. Look one group ahead.')
  if (r.duration!==null && r.duration<80) return zh?'音高已经跟上，注意按住和松开的时间。':'Watch the note tails and match the release time.'
  if (r.weak) return zh?'在薄弱段稳定节拍，再复测。':'Steady the pulse in the highlighted passage, then retest.'
  return zh?'这一轮没有明显薄弱段。可以复测稳定性或提高速度。':'No weak passage this time. Repeat for consistency or increase the speed.'
}

export function nextPlan(r) {
  const [start,end]=r.weak||[r.start,r.end]
  return {hand:r.hand,start,end,speed:r.weak?Math.min(.5,r.speed):r.speed}
}

export function reportLine(r,zh) {
  const delta=r.delta===null?(zh?'首次':'Baseline'):(r.delta>0?'+':'')+r.delta+(zh?' 分':' points')
  return r.score+'/100 · '+delta+' · '+(zh?'漏音 ':'Miss ')+r.miss+' · '+(zh?'多按 ':'Extra ')+r.extra
}

export const pianoOrigin=()=>location.origin
export const teacherOrigin=pianoOrigin
