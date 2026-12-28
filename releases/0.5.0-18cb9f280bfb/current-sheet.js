import {readCurrentPage} from './read-sheet.js'
import {run} from './agent-engine.js'

// Match only local requests about the open page. Never treat a model reply as consent.
export function sheetIntent(text,ready=false) {
  if (/不要|不用|别(?:再|弹|读|教|发|播|识别|演奏)|暂不|不想|不许|先不|禁止|取消|停止|关闭|\b(no|not|never|stop|cancel)\b|don't/i.test(text))return
  const page=/读谱|识谱|乐谱|曲谱|简谱|五线谱|这张谱|这页|当前谱|这份谱|谱子|打开的谱|打开了|看得到|能看|看见|\b(sheet|page|score|notation|opened)\b/i.test(text)
  const learn=/教我|带我练|跟练|陪我练|teach me|help me practi[cs]e/i.test(text)
  const play=/弹|演奏|示范|播放|听听|\b(play|perform|demonstrate)\b/i.test(text)
  const read=/识谱|识别|读谱|读取|读一下|读这|看|打开了|分析|什么调|几拍|\b(read|scan|see|recognize|opened)\b/i.test(text)
  const direct=/^(?:请|帮我|你|请你)?(?:读谱|识谱|识别|识别一下|教我弹|教我弹这首|弹给我听|演奏一下|示范一下|带我练|teach me to play|read this)[吧。！.!]?$/i.test(text)
  const follow=/^(?:请|帮我|再)?(?:弹一下|弹一遍|再弹一次|演奏|示范|只弹左手|只弹右手|慢一点|teach me|play(?: it)?|slower|again)[吧。！.!]?$/i.test(text)
  const measure=text.match(/第\s*(\d+|[一二三四五六七八九十])\s*小节|(?:bar|measure)\s*(\d+)/i)
  if (!page && !direct && !measure && !(ready && follow))return
  if (!learn && !play && !read && !follow)return
  const n=measure?.[1]||measure?.[2]
  const bar=n?(/^\d+$/.test(n)?Number(n):'〇一二三四五六七八九十'.indexOf(n)):undefined
  const question=/[?？]|吗|能否|可不可以|能不能|^(?:can|could) you/i.test(text)
  return {action:question?'read':learn?'learn':play||follow?'play':'read',
    hand:/右手|right hand/i.test(text)?'right':/左手|left hand/i.test(text)?'left':/双手|both hands/i.test(text)?'both':undefined,
    slow:/慢|半速|slow|half speed/i.test(text),bar}
}

export function mountCurrentSheet({frame,t,el,task,show,ask,settings,engine}) {
  const card=el('currentSheet'),area=el('sheetArea'),from=el('sheetFrom'),hand=el('sheetHand'),speed=el('sheetSpeed')
  const info=()=>frame.currentSheet?.info()
  let cached,reading,version
  function clear(){
    reading?.abort()
    cached=undefined
    el('sheetControls').hidden=true
    el('sheetInfo').textContent=t('识别前会请你确认。仅发送所选谱面。','Only the selected music image is sent, after approval.')
    from.replaceChildren()
    hand.value='both'
    hand.options[0].disabled=hand.options[2].disabled=false
    speed.selectedIndex=0
  }
  function update(){
    const page=info()
    if(version!==page?.version)clear()
    version=page?.version
    card.hidden=!page || !el('peerBox').hidden
    if(!page)return
    el('sheetPage').textContent=(page.format==='PDF'?'PDF':t('图片','Image'))+' · '+page.page+' / '+page.pages
  }
  frame.addEventListener('workspace-ready',update)
  frame.addEventListener('sheet-change',update)
  new MutationObserver(()=>{if(frame.hidden)reading?.abort()}).observe(frame,{attributes:true,attributeFilter:['hidden']})
  area.onchange=clear
  clear()
  update()

  function present(data){
    const {info,measures,combined,hands,shared,duplicates,staffMismatch}=data
    const summary=[info.title,info.key,info.meter,info.bpm+' BPM',measures.length+t(' 小节',' bars'),combined.length+t(' 音',' notes')].filter(Boolean).join(' · ')
    const notices=[]
    if(shared)notices.push(t('双手同键 '+shared+' 处，分手练习保留原声部。',shared+' shared keys; separate parts preserved.'))
    if(duplicates)notices.push(t('已合并 '+duplicates+' 个和弦重复音。',duplicates+' duplicate chord tones merged.'))
    if(staffMismatch)notices.push(t('声部标记不一致，请核对左右手。','Staff count mismatch. Check both hands.'))
    el('sheetInfo').textContent=[summary,...notices].join(' · ')
    show(t('已读谱：','Read: ')+summary+t('。请对照原谱核对音符和小节位置。',' · Check notes and measure positions against the page.'),'receipt')
    from.replaceChildren(...measures.map((_,i)=>new Option(t('第 '+(i+1)+' 小节','Bar '+(i+1)),String(i))))
    hand.options[0].disabled=hand.options[2].disabled=!hands[0]
    hand.value=hands[0]?'both':'right'
    el('sheetControls').hidden=false
  }

  async function recognize(model,signal,budget){
    const page=info()
    const view=area.value==='view'
    const capture=frame.currentSheet.capture(page.version,view)
    const preview=el('sheetPreview')
    const cancel=new AbortController()
    reading=cancel
    const stop=AbortSignal.any([signal,cancel.signal])
    const action=el('cancelLive')
    try {
      preview.src=capture.image
      try {
        await preview.decode()
      } catch {
        if (stop.aborted) return false
        show(t('预览加载失败，未发送图片。请刷新页面后重试。','Preview unavailable. Nothing sent. Refresh and try again.'),'error')
        return false
      }
      stop.throwIfAborted()
      if(frame.hidden || info()?.version!==page.version || engine()!==model)return false
      preview.hidden=false
      const consent=await ask(t('已看到打开的谱页，允许识别吗？','Sheet open. Allow recognition?'),model.userRouter.baseUrl,
        t('第 '+page.page+' 页','Page '+page.page)+' · '+area.selectedOptions[0].textContent+
        t('。仅发送下方图片和读谱指令，不发送文件名、其他页或聊天记录。可能产生费用。',' · Only this image and transcription instructions. No filename, other pages or history. Charges may apply.'),
        stop,t('允许一次','Allow once'))
      if(!consent){
        show(t('已取消，未发送谱面。','Cancelled. No sheet sent.'),'receipt')
        return false
      }
      stop.throwIfAborted()
      if(frame.hidden || info()?.version!==page.version || engine()!==model)throw Error(t('谱页或模型已变化。','Page or model changed.'))
      action.hidden=false
      action.textContent=t('停止识别','Stop reading')
      const status=el('status')
      status.textContent=t('正在识别谱面…','Reading notation…')
      status.scrollIntoView({block:'nearest'})
      let result
      // A dedicated vision call: no chat history, agent tools or persisted page contents.
      await run(model,'',null,stop,budget,async()=>{
        result=await readCurrentPage(model,capture,stop,count=>{
          status.textContent=t('已读 '+count+' 小节…','Read '+count+' bars…')
        })
      })
      stop.throwIfAborted()
      if(frame.hidden || info()?.version!==page.version || engine()!==model)return false
      cached=result
      present(result)
      return true
    } catch(error){
      if(signal.aborted)throw error
      if(stop.aborted)throw Error(t('谱页已变化或关闭，识别已取消。','Page changed or closed. Reading cancelled.'))
      if(error.name==='SheetTimingError')throw Error(t(
        '第 '+error.measure+' 小节，第 '+error.event+' 个事件的时值无效（'+error.label+'）。请选“可见区域”重读这一段。',
        error.message+' Try reading this passage with Visible area.'))
      throw Error(t('识别未完成，请尝试清晰的可见区域或支持图片的模型。','Could not read this page. Try a clearer area or a vision model. ')+error.message)
    } finally {
      preview.hidden=true
      preview.removeAttribute('src')
      action.hidden=true
      action.textContent=t('停止创作与演奏','Stop composing and playing')
      reading=undefined
    }
  }

  function request({action,bar,slow,hand:part},text){
    const page=info(),model=engine()
    if (!page || frame.hidden)return
    if ((!cached || action==='read') && !model){
      settings(true)
      show(t('已看到打开的谱页。请先设置支持图片的模型，再点击“识别乐谱”。','Sheet open. Set up a vision model, then choose Read sheet.'),'receipt')
      return
    }
    task(async(signal,budget)=>{
      if(text)show(text,'visitor')
      if(action!=='read' && frame.transport.state().status!=='idle')
        throw Error(t('请先停止当前演奏、录制或练习。','Stop playback, recording or practice first.'))
      if(cached && text && action==='read' && !/重新|再次|re-?scan|again/i.test(text)){
        show(el('sheetInfo').textContent,'receipt')
        card.scrollIntoView({block:'nearest'})
        return
      }
      const fresh=!cached || action==='read'
      if (fresh && !await recognize(model,signal,budget))return
      if (info()?.version!==page.version || !cached)return
      if(action!=='read'){
        if (bar!==undefined && (!bar || bar>cached.measures.length))throw Error(t('请选择有效的小节。','Choose a valid bar.'))
        if (part==='left' && !cached.hands[0])throw Error(t('未识别到左手声部。','No left hand detected.'))
        if (part)hand.value=part
        if (bar)from.value=String(bar-1)
        if (slow || (fresh && action==='learn'))speed.value='0.5×'
        const learn=action==='learn'
        const notes=hand.value==='both'?cached.combined:cached.notes
        await frame.currentSheet.perform(page.version,notes,cached.measures,hand.value,parseFloat(speed.value),Number(from.value),learn,signal)
        show('✓ '+(learn?t('跟练','Learn'):t('谱面演奏','Sheet playback'))+' · '+from.selectedOptions[0].textContent+' · '+hand.selectedOptions[0].textContent+' · '+speed.value,'receipt')
      }
      if (!frame.hidden)card.scrollIntoView({block:'nearest'})
    })
  }
  for(const action of ['Read','Play','Learn'])el('sheet'+action).onclick=()=>request({action:action.toLowerCase()})
  return {clear,update,handle(text){
    if(!info())return false
    const intent=sheetIntent(text,!!cached)
    if(!intent)return false
    request(intent,text)
    return true
  }}
}
