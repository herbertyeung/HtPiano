import {t as buildCues} from "./index-score-tempo-v1.js";
import {centeredScoreTop} from "./score-follow-final-v3.js";
const rate=48000;


// Only scores authored on the recording's beat grid can use notation to
// advance through silent bars. Other recordings follow their matched attacks.
function measureFrames(xml          , take      ) {
  const click = take.metronome
  if (!click || !xml.querySelector('miscellaneous-field[name="htpiano-measure-clock"]')) return undefined
  let frame = click.firstBeat
  let beats = 4
  let beatType = 4
  const part = xml.querySelector('part')
  return Array.from(part?.querySelectorAll('measure') ?? [], bar => {
    const result = Math.round(frame)
    beats = Number(bar.querySelector('time > beats')?.textContent ?? beats)
    beatType = Number(bar.querySelector('time > beat-type')?.textContent ?? beatType)
    frame += beats*4/beatType * rate*60/click.bpm
    return result
  })
}

                                          

                                                



                                                              
                                                                
const steps                        = { C:0,D:2,E:4,F:5,G:7,A:9,B:11 }
const degrees = ['1','♯1','2','♭3','3','4','♯4','5','♭6','6','♭7','7']
const tonicNames = ['C','♭D','D','♭E','E','F','♭G','G','♭A','A','♭B','B']

function rhythm(bar         ) {
  const beats        =[]
  let tick=0
  for(const n of bar.querySelectorAll('note')){
    const duration=Number(n.querySelector('duration')?.textContent)
    if(n.querySelector('chord')) {
      if(n.id) beats.at(-1) .chord.push(n)
      continue
    }
    if(n.querySelector('tie[type=stop]')) beats.at(-1) .duration+=duration
    else beats.push({tick,duration,chord:n.id?[n]:[]})
    tick+=duration
  }
  return beats
}

function svg                                      (parent         , tag   , attrs                              , text         ) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v))
  if(text) node.textContent=text
  parent.append(node)
  return node
}

// This reader is used for paired scores with exact event IDs.
// Normal MusicXML imports still go through OpenSheetMusicDisplay.
function jianpu(xml          , take      )        {
  const root=document.createElement('div')
  root.className='jianpu'
  const title=document.createElement('h3')
  title.textContent=xml.querySelector('work-title') .textContent
  let fifths=Number(xml.querySelector('fifths') .textContent)
  const tonic=()=>((fifths*7)%12+12)%12
  const divisions=Number(xml.querySelector('divisions')?.textContent)||8
  const parts=Array.from(xml.querySelectorAll('part'),p=>Array.from(p.querySelectorAll('measure')))
  const meta=document.createElement('div')
  meta.className='jpCaption'
  const bars=document.createElement('div')
  bars.className='jpBars'
  root.append(title,meta,bars)
  const time=xml.querySelector('time')
  const labels=['1 = '+tonicNames[tonic()]+'　'+(time?.querySelector('beats')?.textContent||4)+'/'+(time?.querySelector('beat-type')?.textContent||4),
    '♩ ≈ '+(xml.querySelector('per-minute')?.textContent || (fifths===-5?'70':'114'))]
  for(const label of labels){
    const text=document.createElement('span')
    text.textContent=label
    meta.append(text)
  }
  const positions        =[]
  const cues=buildCues(take)
  const lyricSpace=xml.querySelector('lyric > text') ? 26 : 0
  let matched=0
  for(let i=0;i<parts[0].length;i++){
    const measureKey=parts[0][i].querySelector('fifths')
    if(measureKey) fifths=Number(measureKey.textContent)
    const key=57+(tonic()+3)%12
    const hands=parts.map(p=>rhythm(p[i]))
    const slots=Array.from(new Set(hands.flatMap(notes=>notes.flatMap(n=>{
      const slots=[n.tick]
      for(let j=divisions;j<=n.duration-divisions;j+=divisions) slots.push(n.tick+j)
      return slots
    })))).sort((a,b)=>a-b)
    const width=320
    const unit=(width-22)/slots.length
    const measure=svg(bars,'svg',{viewBox:`0 0 320 ${190+lyricSpace}`,class:'jpBar','data-measure':parts[0][i].getAttribute('number')||i+1})
    svg(measure,'rect',{class:'jpMeasureInk',x:2,y:20,width:315,height:157+lyricSpace,rx:7})
    svg(measure,'text',{x:5,y:13,class:'jpNumber'},parts[0][i].getAttribute('number')||String(i+1))
    const signature=parts[0][i].querySelector('beats')?.textContent
    if(i && signature)svg(measure,'text',{x:30,y:13,class:'jpNumber'},signature+'/4')
    const section=parts[0][i].querySelector('direction-type > words')?.textContent
    if(section || (i && measureKey)) svg(measure,'text',{x:65,y:13,class:'jpNumber'},
      [section,i&&measureKey?'1 = '+tonicNames[tonic()]:''].filter(Boolean).join(' · '))
    svg(measure,'path',{d:`M318 23v${152+lyricSpace}`,stroke:'currentColor','stroke-width':i===parts[0].length-1?4:1.3})
    if (i===parts[0].length-1) svg(measure,'path',{d:`M312 23v${152+lyricSpace}`,stroke:'currentColor'})
    const px=(tick       )=>11+(slots.indexOf(tick)+.5)*unit
    for (const [row,beats] of hands.entries()) {
      const y=59+row*(82+lyricSpace)
      for(const [at,beat] of beats.entries()){
        const {tick,duration,chord}=beat
        const x=px(tick)
        const count=chord.length
        const gap=count>3?19:count>2?24:29
        if(!count) svg(measure,'text',{x,y},'0')
        let lowest=y+10
        chord.forEach((note,j)=>{
          const step=note.querySelector('step') .textContent 
          const midi=12*(1+Number(note.querySelector('octave') .textContent))+steps[step]+Number(note.querySelector('alter')?.textContent??0)
          const [,index,start,end]=note.id.split('-').map(Number)
          const cue=cues[index]
          if(!cue || cue.midi!==midi || cue.start!==start || cue.end!==end || cue.hand!==1-row || positions[index]) throw Error('Score does not match recording')
          const node=svg(measure,'g',{'data-note':index,class:row?'jpLeft':'jpRight'})
          positions[index]={start,end,node}
          matched++
          const yy=y+(j-(count-1)/2)*gap
          const octave=Math.floor((midi-key)/12)
          const digit=degrees[(midi-key+120)%12]
          const size=count>3?14:count>2?17:count>1?20:Math.min(24,unit*.95)
          const radius=Math.min(unit*.49,size*.64)
          svg(node,'rect',{x:x-radius,y:yy-size*.56,width:2*radius,height:size*1.12,rx:5})
          svg(node,'text',{x,y:yy,'font-size':size},digit)
          const lyric=note.querySelector('lyric > text')?.textContent
          if(lyric) svg(node,'text',{x,y:110,class:'jpLyric','font-size':Math.min(19,unit*.9)},lyric)
          for(let d=0;d<Math.abs(octave);d++){
            const cy=yy-Math.sign(octave)*(size*.48+2+d*4)
            svg(node,'circle',{cx:x,cy,r:1.7})
            lowest=Math.max(lowest,cy+3)
          }
        })
        for(let j=divisions;j<=duration-divisions;j+=divisions) svg(measure,'text',{x:px(tick+j),y},count?'–':'0')
        if ([.375,.75,1.5].includes(duration/divisions)) svg(measure,'circle',{cx:x+Math.min(15,unit*.42),cy:y-1,r:1.9})
        const lines=duration<=divisions*.1875?3:duration<=divisions*.375?2:duration<divisions?1:0
        for(let k=0;k<lines;k++){
          const next=beats[at+1]
          const join=next && Math.floor(next.tick/divisions)===Math.floor(tick/divisions) && next.duration<divisions/(2**k)
          const bottom=Math.max(y+34,lowest)+k*4
          svg(measure,'path',{d:'M'+(x-unit*.34)+' '+bottom+'H'+(join?px(next.tick)-unit*.34:x+unit*.34),
            stroke:'currentColor','stroke-width':1.5})
        }
      }
    }
  }
  if(matched!==cues.length) throw Error('Incomplete score')
  let cursor=0,last=-1
  let current                       
  let selected                       
  const measureClock=measureFrames(xml,take)
  const measureNodes=Array.from(bars.children)                
  const active=new Set       ()
  function clear() {
    for(const glyph of active) glyph.node.classList.remove('jpOn')
    active.clear()
    cursor=0
    last=-1
    current=undefined
    selected?.classList.remove('jpMeasureOn')
    selected=undefined
  }
  function update(frame       ,follow        ,force=false) {
    const jump=frame<last || frame-last>12000 || force
    if(jump) clear()
    last=frame
    for(const glyph of active) if(glyph.end<=frame) {
      glyph.node.classList.remove('jpOn')
      active.delete(glyph)
    }
    while(cursor<positions.length && positions[cursor].start<=frame){
      const glyph=positions[cursor++]
      if(glyph.end<=frame) continue
      glyph.node.classList.add('jpOn')
      active.add(glyph)
    }
    const measure=measureClock ? Math.max(0,measureClock.findLastIndex(start=>start<=frame)) : -1
    const bar=(measure>=0 ? measureNodes[measure] : positions[Math.max(0,cursor-1)]?.node.ownerSVGElement) ?? undefined
    if(bar!==selected) {
      selected?.classList.remove('jpMeasureOn')
      bar?.classList.add('jpMeasureOn')
      selected=bar
    }
    if(!follow || !root.isConnected) return
    if(!bar || bar===current || !root.clientWidth) return
    current=bar
    const paper=root.parentElement 
    const rect=bar.getBoundingClientRect(), area=paper.getBoundingClientRect()
    const horizontal=rect.left<area.left || rect.right>area.right || jump
    const y=rect.top-area.top+paper.scrollTop
    const first=rect.top===bars.firstElementChild?.getBoundingClientRect().top
    const keepTitle=first && (cursor<=1 || y+rect.height<=area.height)
    if(!keepTitle && paper.scrollHeight>paper.clientHeight) {
      const extra=Math.ceil(y+(rect.height-paper.clientHeight)/2-(paper.scrollHeight-paper.clientHeight))
      if(extra>0) root.style.marginBottom=((Number.parseFloat(root.style.marginBottom)||0)+extra)+'px'
    }
    const top=keepTitle ? 0 : centeredScoreTop(paper,rect,jump)
    if(top!==paper.scrollTop || horizontal) {
      const x=rect.left-area.left+paper.scrollLeft
      paper.scrollTo({
        top,
        left:horizontal ? Math.max(0,x-12) : paper.scrollLeft,
        behavior:jump||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',
      })
    }
  }
  return {pages:1,page:async()=>root,dispose:clear,timed:{update,clear}}
}

export {jianpu};