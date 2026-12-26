import {renderMarkdown} from '/runtime/cruse-render.js'

// In a short floating panel the whole document scrolls, not just the transcript.
function viewport(scroll){
  return getComputedStyle(scroll).overflowY==='visible'?document.scrollingElement:scroll
}
const atBottom=box=>box.scrollHeight-box.scrollTop-box.clientHeight<=1

export function mountJump(scroll,log=scroll){
  const anchor=document.createElement('div')
  anchor.className='jumpAnchor'
  const button=document.createElement('button')
  button.id='jumpLatest'
  button.type='button'
  button.hidden=true
  button.textContent='↓'
  button.setAttribute('aria-controls',scroll.id)
  anchor.append(button)
  scroll.after(anchor)
  // Follow belongs to the transcript, not a single model round. Inserting a
  // status, receipt or answer changes the bottom but not the reader's intent.
  let following=true,leadIn,leadTop
  let lastBox,lastWidth,reading
  function visibleTop(box){
    if(box===scroll)return scroll.getBoundingClientRect().top
    const header=document.querySelector('header')
    return getComputedStyle(header).position==='sticky'?header.offsetHeight:0
  }
  // Rewrapping earlier replies changes their cumulative height. Anchor the
  // first visible message, rather than an absolute offset into the log.
  function capture(box){
    const top=visibleTop(box)
    for(const node of log.children){
      const rect=node.getBoundingClientRect()
      if(!rect.height || rect.bottom<=top+1)continue
      if(rect.top>=top+box.clientHeight)break
      return {node,offset:rect.top-top,height:rect.height,scrollTop:box.scrollTop}
    }
    return {scrollTop:box.scrollTop}
  }
  function resume(box,mark){
    const rect=mark.node?.getBoundingClientRect()
    if(!rect?.height){box.scrollTop=mark.scrollTop;return}
    // A partially read paragraph can become shorter than its old offset.
    const offset=mark.offset<0?mark.offset*rect.height/mark.height:mark.offset
    box.scrollTop+=rect.top-visibleTop(box)-offset
  }
  function remember(box){
    lastBox=box
    lastWidth=log.clientWidth
    reading=following || !log.clientHeight?null:capture(box)
  }
  function syncViewport(){
    const box=viewport(scroll)
    if(log.clientHeight && (box!==lastBox || log.clientWidth!==lastWidth)){
      if(reading && !following)resume(box,reading)
      lastBox=box
      lastWidth=log.clientWidth
    }
    return box
  }
  function update(){
    button.hidden=!log.childElementCount || !log.clientHeight || atBottom(syncViewport())
  }
  function track(){
    const box=syncViewport()
    // Revealing the lead-in is programmatic. A subsequent manual scroll
    // takes priority, even while the piano is still preparing the score.
    if(log.clientHeight && (!leadIn || Math.abs(box.scrollTop-leadTop)>1)){
      leadIn=null
      following=atBottom(box)
      remember(box)
    }
    update()
  }
  function restore(position){
    leadIn=null
    const box=viewport(scroll)
    if(position && typeof position==='object')resume(box,position)
    else box.scrollTop=position??box.scrollHeight
    following=atBottom(box)
    remember(box)
    update()
  }
  function position(){
    return following?null:capture(syncViewport())
  }
  function follow(){
    if(!log.clientHeight)return
    const box=syncViewport()
    if(!following)return
    if(leadIn?.isConnected){
      box.scrollTop+=leadIn.getBoundingClientRect().top-visibleTop(box)-6
      leadTop=box.scrollTop
    }else box.scrollTop=box.scrollHeight
  }
  function ensureVisible(message){
    if(!following)return
    leadIn=message
    follow()
  }
  function releaseLeadIn(){
    if(!leadIn)return
    leadIn=null
    follow()
  }
  const latest=()=>restore(null)
  button.onclick=latest
  scroll.addEventListener('scroll',track)
  // The jump anchor can itself change the height of the scrollport.
  const changes=new ResizeObserver(()=>requestAnimationFrame(update))
  changes.observe(scroll)
  if(log!==scroll){
    for(const child of scroll.children)changes.observe(child)
    window.addEventListener('scroll',track)
  }
  return {button,latest,follow,restore,position,ensureVisible,releaseLeadIn}
}

// Suppress an unfinished bold delimiter in a streaming preview only.
function preview(source){
  const line=source.slice(source.lastIndexOf('\n')+1)
  if(source.includes('```') || line.includes('`'))return source
  if(line.endsWith('*') && !line.endsWith('**'))source=source.slice(0,-1)
  if(source.slice(source.lastIndexOf('\n')+1).split('**').length%2===0){
    const at=source.lastIndexOf('**')
    return source.slice(0,at)+source.slice(at+2)
  }
  return source
}

// Only the completed, parsed answer enters history. A tool round can supersede
// this provisional text, so keep it separate from receipts and action buttons.
export function answerStream(log,timeline,signal,{prefix='',onStart}={}) {
  let node,block,source='',pending='',tail='',frame,structured=false
  timeline.follow()
  function paint(){
    frame=undefined
    if(signal.aborted || !pending)return
    if(!node){
      node=document.createElement('div')
      node.setAttribute('aria-busy','true')
      block=document.createElement('div')
      node.append(block)
      source=prefix
      log.append(node)
      onStart?.()
    }
    source+=pending
    pending=''
    // Keep completed paragraphs stable. Blank lines in code are not boundaries.
    const boundary=source.lastIndexOf('\n\n')
    if(boundary>=0 && !source.includes('```')){
      renderMarkdown(block,source.slice(0,boundary))
      source=source.slice(boundary+2)
      block=document.createElement('div')
      node.append(block)
    }
    renderMarkdown(block,preview(source))
    timeline.follow()
  }
  function delta(part){
    if(signal.aborted || structured || !part)return
    tail+=part
    pending+=part
    // The runtime unwraps presentation envelopes and fenced payloads at completion.
    if((!node && /^\s*\{/.test(pending)) || /```(?:cruse-ui|json)/i.test(tail)){
      structured=true
      pending=''
      return
    }
    tail=tail.slice(-10)
    if(!frame && (node || pending.trim())){
      if(!node)signal.addEventListener('abort',reset,{once:true})
      frame=requestAnimationFrame(paint)
    }
  }
  function reset(){
    if(frame)cancelAnimationFrame(frame)
    signal.removeEventListener('abort',reset)
    node?.remove()
    node=block=frame=undefined
    source=pending=tail=''
    structured=false
  }
  function finish(answer){
    signal.removeEventListener('abort',reset)
    if(frame)cancelAnimationFrame(frame)
    if(!node){
      node=document.createElement('div')
      log.append(node)
    }
    renderMarkdown(node,prefix+answer)
    node.removeAttribute('aria-busy')
    timeline.follow()
    node=block=undefined
  }
  return {delta,reset,finish}
}
