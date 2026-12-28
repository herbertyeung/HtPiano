import {aiZh,aiEn} from './assistant-name.js'
const el=id=>document.getElementById(id)

export function mountNavigation({frame,host,t,guest,timeline}) {
  const panes=[...document.querySelectorAll('[data-pane]')]
  const scroll=el('scroll'),back=el('back')
  let current='',chatPosition=0,returnFocus
  window.addEventListener('resize',()=>{
    if(!current && scroll.clientHeight && el('intro').hidden)timeline.follow()
  })
  function translate(){
    const titles={conversations:t('历史对话','Chat history'),tools:t('快捷操作','Quick actions'),
      workshop:t('乐谱与练习','Score & practice'),exports:t('导出乐谱','Export score'),setup:t('AI 设置','AI settings')}
    el('panelTitle').textContent=titles[current] || (guest?'Listening Room':t(aiZh,aiEn))
    for(const [id,title] of Object.entries({back:t('返回对话','Back to chat'),history:titles.conversations,
      newChat:t('新对话','New chat'),add:titles.tools,cardMore:t('作品选项','Score options')})){
      el(id).title=title
      el(id).setAttribute('aria-label',title)
    }
  }
  function open(view=''){
    if(current===view)return
    if(!current){
      chatPosition=timeline.position()
      returnFocus=document.activeElement
    }
    if(current==='workshop' && !el('workDiscard').hidden)el('workDiscard').querySelector('[value=no]').click()
    current=view
    for(const pane of panes)pane.hidden=pane.id!==view
    document.body.dataset.view=view
    back.hidden=!view
    translate()
    if(view)timeline.restore(0)
    else timeline.restore(chatPosition)
    const focus=view?back:returnFocus?.isConnected&&returnFocus.offsetWidth?returnFocus:el('message')
    focus.focus({preventScroll:true})
  }
  el('add').hidden=guest
  el('add').onclick=()=>open('tools')
  if(!guest){
    const fold=el('foldPanel'),foldKey='htpiano.pianist.fold.v1'
    el('foldOption').hidden=false
    try {fold.defaultChecked=localStorage.getItem(foldKey)!=='off'} catch { /* Optional device layout. */ }
    fold.onchange=()=>{
      fold.defaultChecked=fold.checked
      try {localStorage.setItem(foldKey,fold.checked?'on':'off')}
      catch {el('setupError').textContent=t('收起偏好仅本页生效。','Layout preference applies to this page only.')}
    }
    const narrow=parent.matchMedia('(max-width:1023px), (max-height:550px)')
    let expanded=false
    function compact(){
      const body=host.body.classList
      const playing=body.contains('replaying') && !body.contains('practicing') && !body.contains('recording')
      el('workStop').hidden=!playing
      el('workPlay').hidden=el('cardPlay').hidden=playing
      el('cardPlaying').hidden=!playing
      el('quickActions').hidden=playing
      if(!playing)expanded=false
      // Keep the iframe connected: hiding it cancels live composition and score requests.
      const floating=frame.classList.contains('floating') && fold.checked
      const mini=playing && !expanded && (narrow.matches || body.contains('touch') || floating) &&
        current!=='setup' && el('review').hidden && el('workDiscard').hidden && !frame.hidden
      if(mini===frame.classList.contains('mini'))return
      frame.classList.toggle('mini',mini)
      el('mini').hidden=!mini
    }
    function expand(){expanded=true;compact()}
    el('expand').onclick=()=>{expand();(current?back:el('message')).focus({preventScroll:true})}
    el('miniStop').onclick=()=>{
      if(!el('cancelLive').hidden)el('cancelLive').click()
      if(frame.transport?.playbackId()!=null)frame.transport.stop()
    }
    const watch=new MutationObserver(compact)
    watch.observe(host.body,{attributeFilter:['class']})
    watch.observe(frame,{attributeFilter:['hidden','class']})
    for(const id of ['review','setup','workDiscard'])watch.observe(el(id),{attributeFilter:['hidden']})
    narrow.addEventListener('change',compact)
    frame.addEventListener('pianist-expand',expand)
    compact()
  }
  translate()
  return {open,translate,get view(){return current},resetChatPosition(atEnd){
    chatPosition=atEnd?null:0
    returnFocus=null
    if(!current)timeline.restore(chatPosition)
  }}
}
