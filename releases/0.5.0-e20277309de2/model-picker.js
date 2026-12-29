import {endpoint,listModels,testModel} from './agent-engine.js'
import {isSolChat} from './provider.js'

// Model discovery and the one-shot test operate on the settings draft.
// Neither one activates a connection, writes storage or starts a chat turn.
export function mountModelPicker({model,router,key,t,connection,known,enabled}){
  const el=id=>document.getElementById(id)
  const root=el('modelPicker'),toggle=el('modelToggle'),popup=el('modelPopup')
  const list=el('knownModels'),info=el('modelListInfo'),refresh=el('refreshModels')
  const test=el('testModel'),status=el('modelStatus')
  let request,items=[],filtered=[],index=-1,query=''

  function render(){
    const available=enabled()
    toggle.hidden=test.hidden=!available
    const label=popup.hidden?t('打开并刷新模型列表','Open and refresh models'):t('收起模型列表','Close model list')
    toggle.title=label
    toggle.setAttribute('aria-label',label)
    list.setAttribute('aria-label',t('可用模型','Available models'))
    model.placeholder=t('选择或输入模型 ID','Select or enter model ID')
    test.disabled=!!request?.testing || model.disabled
    refresh.disabled=!!request && !request.testing
    toggle.disabled=model.disabled || !!request?.testing
  }
  function result(node,text,state=''){
    node.dataset.state=state
    node.textContent=text
  }
  function cancel(){
    request?.controller.abort()
    request=undefined
    list.removeAttribute('aria-busy')
    test.removeAttribute('aria-busy')
  }
  function close(){
    if(!request?.testing)cancel()
    popup.hidden=true
    for(const control of [model,toggle])control.setAttribute('aria-expanded','false')
    model.removeAttribute('aria-activedescendant')
    list.replaceChildren()
    items=filtered=[]
    index=-1
    query=''
    render()
  }
  function reset(){
    cancel()
    close()
    result(status,'')
    result(info,'')
  }
  function highlight(next){
    list.children[index]?.removeAttribute('data-active')
    index=next
    const option=list.children[next]
    if(!option)return model.removeAttribute('aria-activedescendant')
    option.toggleAttribute('data-active',true)
    model.setAttribute('aria-activedescendant',option.id)
    option.scrollIntoView({block:'nearest'})
  }
  function showOptions(){
    filtered=items.filter(id=>id.toLowerCase().includes(query))
    list.replaceChildren(...filtered.map((id,i)=>{
      const option=document.createElement('div')
      option.id='modelOption'+i
      option.setAttribute('role','option')
      option.setAttribute('aria-selected',String(id===model.value.trim()))
      option.textContent=id
      return option
    }))
    highlight(-1)
    if(info.dataset.state==='error'||request)return
    const n=filtered.length
    const value=model.value.trim()
    if(!n)result(info,t('没有匹配项，可手动输入','No matches. Enter an ID manually.'))
    else if(!query && value && !items.includes(value))result(info,t(n+' 个模型 · 当前 ID 未列出',n+' models · Current ID not listed'))
    else result(info,t(n+' 个模型 · 输入可筛选',n+' models · Type to filter'))
  }
  function select(i){
    if(!filtered[i])return
    model.value=filtered[i]
    close()
    model.dispatchEvent(new Event('input',{bubbles:true}))
    model.focus({preventScroll:true})
  }
  function explanation(error,testing){
    if(error?.code==='tool_unconfirmed')return t('模型已响应，但未确认工具调用。','Model responded, but a tool call was not confirmed.')
    if(error===401||error===403)return t('请检查 API 密钥和访问权限','Check your API key and permissions')+' ('+error+')'
    if(error===429)return t('请求过于频繁或额度不足（429）','Rate limit or quota reached (429)')
    if(error?.name==='TimeoutError')return t('请求超时，请重试。','Timed out. Please retry.')
    const code=typeof error==='number'?' ('+error+')':''
    return (testing?t('未收到有效的聊天回复，请检查模型和服务。','No valid chat reply. Check model and provider.'):
      t('无法获取列表，请检查服务地址或手动输入。','List unavailable. Check URL or enter an ID manually.'))+code
  }
  async function run(testing){
    if(!enabled() || model.disabled || request?.testing)return
    reset()
    const draft=connection(),id=model.value.trim(),out=testing?status:info
    if(!testing){
      popup.hidden=false
      for(const control of [model,toggle])control.setAttribute('aria-expanded','true')
    }
    render()
    try{endpoint(draft.url)}catch{return result(out,t('请先填写有效的服务地址。','Enter a valid provider URL.'),'error')}
    if(testing && !id)return result(out,t('请先选择或输入模型。','Choose or enter a model first.'),'error')
    if(testing && !draft.secret)return result(out,t('请先填写 API 密钥。','Enter an API key first.'),'error')
    const current={controller:new AbortController(),testing}
    request=current
    const signal=AbortSignal.any([current.controller.signal,AbortSignal.timeout(testing?20000:12000)])
    ;(testing?test:list).setAttribute('aria-busy','true')
    result(out,testing?t('正在测试模型…','Testing model…'):t('正在获取可用模型…','Loading models…'))
    out.scrollIntoView({block:'nearest'})
    render()
    try{
      const data=testing?await testModel(draft,id,signal):await listModels(draft,signal)
      if(request!==current)return
      signal.throwIfAborted()
      if(!testing){
        if(!data.length)throw Error('No models')
        items=data
      }else{
        const toolTest=isSolChat(draft.url,id)
        if(data && data!==id){
          result(out,(toolTest?t('工具调用测试通过，服务实际返回：','Tool test passed. Provider reported: '):
            t('连接成功，服务实际返回：','Connected. Provider reported: '))+data)
        }else{
          result(out,(toolTest?t('工具调用测试通过 · ','Tool test passed · '):t('测试通过 · ','Test passed · '))+id+
            (data?'':t('（服务未注明实际模型）',' (provider did not report its model)')),'ok')
        }
      }
    }catch(error){
      if(request!==current)return
      result(out,explanation(signal.aborted?signal.reason:error,testing),'error')
      if(!testing)items=[...(known.get(draft.url)||[])]
    }finally{
      if(request===current){
        cancel()
        if(!testing)showOptions()
        render()
        // The settings pane may be shorter than the expanded picker.
        if(testing)status.scrollIntoView({block:'nearest'})
        else {
          popup.scrollIntoView({block:'nearest'})
          if(matchMedia('(pointer:fine)').matches && !query){
            model.focus({preventScroll:true})
            model.select()
          }
        }
      }
    }
  }

  toggle.onclick=()=>popup.hidden?run(false):close()
  refresh.onclick=()=>run(false)
  test.onclick=()=>run(true)
  list.onclick=e=>{
    const option=e.target.closest('[role=option]')
    if(option)select(filtered.indexOf(option.textContent))
  }
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape' && !popup.hidden){
      e.preventDefault()
      e.stopPropagation()
      close()
      model.focus({preventScroll:true})
    }else if(e.target===model && enabled() && (e.key==='ArrowDown'||e.key==='ArrowUp')){
      e.preventDefault()
      if(popup.hidden)void run(false)
      else if(filtered.length)highlight(e.key==='ArrowDown'?(index+1)%filtered.length:
        index<=0?filtered.length-1:index-1)
    }else if(e.target===model && !popup.hidden && e.key==='Enter' && !e.isComposing){
      e.preventDefault()
      if(index>=0)select(index)
      else close()
    }
  })
  model.addEventListener('input',()=>{
    if(request?.testing)reset()
    result(status,'')
    if(popup.hidden)return
    query=model.value.trim().toLowerCase()
    showOptions()
  })
  for(const input of [key,router])input.addEventListener('input',reset)
  document.addEventListener('pointerdown',e=>{if(!popup.hidden && !root.contains(e.target))close()})
  document.addEventListener('focusin',e=>{if(!popup.hidden && !root.contains(e.target))close()})
  el('connection').addEventListener('toggle',()=>{if(!el('connection').open)reset()})
  const visibility=new MutationObserver(()=>{
    if(el('setup').hidden || window.frameElement?.hidden)reset()
  })
  visibility.observe(el('setup'),{attributeFilter:['hidden']})
  if(window.frameElement)visibility.observe(window.frameElement,{attributeFilter:['hidden']})
  return {render,reset}
}
