import {Engine} from '/runtime/engine.js'
import {providerSession,boundHistory,chatBody,isSolChat} from './provider.js'
import {DeadlineClock} from '/runtime/runner.js'
import {RemoteRegistry} from '/runtime/remote.js'
import {setActionWindowPrompt} from '/runtime/action-transport.js'

export function endpoint(value) {
  const u=new URL(value)
  if (u.username || u.password || /[?#@\\\s]/.test(value) ||
      (u.protocol!=='https:' && !(u.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname))))
    throw Error('Use an HTTPS URL without credentials, query or fragment.')
  return u
}

export function checkGraph(network,entry,peerURL) {
  const names=network.config.tools.map(t=>t.name)
  if (!entry.front_man || entry.front_man!==network.findFrontMan() || !names.includes(entry.front_man))
    throw Error('Invalid front agent.')
  if (new Set(names).size!==names.length) throw Error('Duplicate agent.')
  for (const t of network.config.tools) {
    if (t.class || t.code || (t.toolbox && (!t.name.startsWith('website_') || t.toolbox!==t.name)))
      throw Error('Executable peer tools are disabled.')
    for (const ref of t.tools || []) {
      if (peerURL && ref===peerURL) continue
      if (typeof ref!=='string' || !names.includes(ref)) throw Error('Missing tool or unapproved external hop.')
    }
  }
}

// Runs in the panel's own document. Restrict only this realm, never the piano's
// fetch, login, feedback or audio traffic. No BYOK profile storage or cookies.
const request = globalThis.fetch.bind(globalThis)
let selected='', allowedPeer='', turnSignal,provider

// Settings can inspect a draft connection without changing the active
// router, chat history, tool permissions or normal turn's fetch policy.
async function providerCheck({url,secret},body,signal){
  const base=endpoint(url).href.replace(/\/$/,'')
  const model=body?.model
  if(base!==url.replace(/\/$/,'') || url.length>512 || secret.length>4096 ||
      (secret && (url.includes(secret)||model?.includes(secret))))throw Error('Invalid connection')
  const headers={Accept:'application/json'}
  if(secret)headers.Authorization='Bearer '+secret
  const options={headers,signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'}
  if(body){
    if(!secret || !model || model.length>120)throw Error('Invalid model')
    headers['Content-Type']='application/json'
    const limit=new URL(base).hostname==='api.openai.com'?'max_completion_tokens':'max_tokens'
    options.method='POST'
    options.body=chatBody(base,{...body,stream:false,[limit]:64})
  }
  const response=await request(base+(body?'/chat/completions':'/models'),options)
  if(!response.ok)throw response.status
  return response.json()
}

function modelId(value,secret){
  if(typeof value!=='string')return ''
  const id=value.trim()
  return id.length<=120 && !/[\u0000-\u001f\u007f]/.test(id) && !(secret && id.includes(secret)) ? id : ''
}

export async function listModels(connection,signal){
  const result=await providerCheck(connection,undefined,signal)
  const rows=Array.isArray(result)?result:result?.data??result?.models
  if(!Array.isArray(rows))throw Error('Invalid model catalog')
  const ids=rows.map(row=>modelId(typeof row==='string'?row:row?.id??row?.name,connection.secret))
  return [...new Set(ids.filter(Boolean))].sort()
}

export async function testModel(connection,model,signal){
  const checkTools=isSolChat(connection.url,model)
  const content=checkTools?'Call htpiano_check once with empty arguments.':'Reply with OK only.'
  const body={model,messages:[{role:'user',content}]}
  if(checkTools){
    // Only advertise a dummy function. Never dispatch the response to the piano.
    body.tools=[{type:'function',function:{name:'htpiano_check',
      parameters:{type:'object',properties:{},additionalProperties:false}}}]
    body.tool_choice='auto'
  }
  const result=await providerCheck(connection,body,signal)
  const message=result?.choices?.[0]?.message
  if(checkTools){
    const calls=message?.tool_calls,call=calls?.[0]
    if(!Array.isArray(calls) || calls.length!==1 || !call?.id || call.type!=='function' ||
        call.function?.name!=='htpiano_check' || !/^\s*\{\s*\}\s*$/.test(call.function.arguments))
      throw Object.assign(Error('Tool call not confirmed'),{code:'tool_unconfirmed'})
  }else if(typeof message?.content!=='string' || !message.content.trim())throw Error('No chat reply')
  return modelId(result.model,connection.secret)
}

// Bind the bridge fallback to the current approval and deadline, including
// callers that never finish the hidden-frame handshake.
if (typeof window!=='undefined') setActionWindowPrompt(({url,origin,signal})=>{
  if (!turnSignal || origin!==allowedPeer || new URL(url).origin!==origin)
    throw Error('Bridge origin not approved.')
  const stop=AbortSignal.any([turnSignal,signal].filter(Boolean))
  stop.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const dialog=document.createElement('dialog')
    const open=document.createElement('button'),cancel=document.createElement('button')
    open.textContent='Open action site'
    open.className='primary'
    cancel.textContent='Cancel'
    dialog.onclose=()=>dialog.remove()
    const dismiss=()=>{
      stop.removeEventListener('abort',cancelRequest)
      dialog.close()
    }
    const cancelRequest=()=>{
      dismiss()
      reject(Error('Bridge request cancelled or timed out.'))
    }
    open.onclick=()=>{
      const popup=window.open(url,'_blank','popup,width=700,height=650')
      if (!popup) { open.textContent='Allow popups, then try again';return }
      dismiss()
      resolve(popup)
    }
    dialog.oncancel=event=>{event.preventDefault();cancelRequest()}
    cancel.onclick=cancelRequest
    stop.addEventListener('abort',cancelRequest,{once:true})
    dialog.append('Continue at '+origin+' to review this request.',document.createElement('br'),cancel,open)
    document.body.append(dialog)
    dialog.showModal()
  })
})
if (typeof window!=='undefined') window.fetch = (input, options={}) => {
  const u=new URL(input,location.href)
  const post=options.method==='POST'
  if (post) {
    if (!turnSignal || turnSignal.aborted || !selected || u.href!==selected+'/chat/completions') throw Error('Unselected model endpoint.')
  } else {
    if (new Headers(options.headers).has('Authorization')) throw Error('Credential on public request.')
    if (u.origin!==location.origin && u.origin!==allowedPeer) throw Error('Origin not approved.')
  }
  const send=init=>request(u,{...init,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([options.signal,turnSignal,AbortSignal.timeout(post?(scoreRequests.has(options.signal)?180000:90000):10000)].filter(Boolean))})
  return post?provider.send(send,options):send(options)
}

// A local turn has 90 s of dialogue plus at most 180 s across score streams.
// Suspend both turn clocks only while a bounded score request is running.
const scoreRequests=new WeakSet()
export function taskBudget(controller) {
  let deadline=Date.now()+90000,remaining=180000,timer,active=false,closed=false
  function arm() {
    timer=setTimeout(()=>controller.abort(new DOMException('Timeout','TimeoutError')),deadline-Date.now())
  }
  arm()
  return {
    begin(composition,signal) {
      controller.signal.throwIfAborted()
      if (active || closed || composition?.clock.isUp(Date.now()) || Date.now()>=deadline || remaining<=0)
        throw new DOMException('Score budget exhausted','TimeoutError')
      const start=Date.now()
      active=true
      scoreRequests.add(signal)
      clearTimeout(timer)
      composition?.clock.pause()
      return {limit:remaining,end() {
        const elapsed=Math.max(0,Date.now()-start)
        remaining=Math.max(0,remaining-elapsed)
        active=false
        scoreRequests.delete(signal)
        deadline+=elapsed
        if (composition) {
          composition.deadline+=elapsed
          composition.clock.resume()
        }
        if (!closed) arm()
      }}
    },
    close(){closed=true;clearTimeout(timer)},
  }
}

class PianoEngine extends Engine {
  _makeCtx(options) {
    if (options.isTop && this.budget) this.beginScore=signal=>this.budget.begin(options.composition,signal)
    return super._makeCtx(options)
  }
  async _compile(base,manifest,entry,options) {
    if (manifest.coded_tools || manifest.networks.filter(n=>n.name===entry.name).length!==1)
      throw Error('Ambiguous or executable network.')
    const origin=new URL(base).origin
    if (new URL(entry.hocon,base+'/').origin!==origin) throw Error('Cross-origin network definition refused.')
    if (origin!==location.origin && manifest.actions) {
      const bridge=endpoint(new URL(manifest.actions.bridge,base+'/').href)
      if (bridge.origin!==origin || !manifest.actions.bridge) throw Error('Invalid action bridge.')
    }
    const result=await super._compile(base,manifest,entry,options)
    checkGraph(result.network,entry,options?.isTop?this.peerURL:null)
    return result
  }
}

// Reject an explicitly incomplete round before the runner can commit history
// or dispatch partial tool arguments. Some providers omit finish_reason.
function completeReply(reply) {
  const cn=document.documentElement.lang.startsWith('zh')
  if(reply.finishReason==='length')
    throw Error(cn?'回答达到长度上限，未保存。请缩短问题或分段提问。':'Response hit the length limit. Try a shorter question.')
  if(reply.finishReason==='content_filter')
    throw Error(cn?'模型服务中止了回答，未保存。':'The provider stopped this response. It was not saved.')
  return reply
}

export async function connect(router,model,key,originUrl=location.origin,peer=null,signal) {
  const url=endpoint(router).href.replace(/\/$/,'')
  if (!key || key==='demo' || !model || model.includes(key) || router.includes(key)) throw Error('Check model name and API key.')
  // Compile the top site before applying an override. This avoids the reference
  // engine's optional probe for a mock manifest on a custom provider.
  const engine=new PianoEngine({originUrl,byokKey:key,modelOverride:model})
  engine.peerURL=peer?.url
  engine.onConsent=async info=>{
    if (!peer || info.kind!=='network' || !turnSignal || turnSignal.aborted ||
      info.peerOrigin!==new URL(peer.url).host || info.requestText.includes(key)) return 'decline'
    const consent=turnSignal
    if (!await peer.approve(info.requestText,consent) || consent.aborted || consent!==turnSignal) return 'decline'
    allowedPeer=new URL(peer.url).origin
    return 'allow'
  }
  if (turnSignal) throw Error('Finish the current request first.')
  turnSignal=signal
  try {await engine.loadTop();signal?.throwIfAborted()}
  finally {turnSignal=undefined}
  engine.userRouter.baseUrl=engine.top.llm.baseUrl=selected=url
  provider=providerSession(url)
  engine.features=provider.features
  const chat=engine.top.llm.chat.bind(engine.top.llm)
  engine.top.llm.chat=async options=>{
    const result=completeReply(await chat(options))
    if (result.toolCalls.length) {
      engine.features.tools='observed'
      if(options.onContentDelta && options.tools?.length)engine.answerStream?.reset()
    }
    if (options.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')))
      engine.features.vision='observed'
    return result
  }
  engine.routerOverride=url
  return engine
}

// Explicit visitor-initiated discovery. Only the declared public read is
// dispatched. The separate discovery engine has no key, chat or private data.
export async function readPianoLibrary(originUrl,origin,signal) {
  if (allowedPeer || turnSignal) throw Error('Finish the current request first.')
  const caller=new PianoEngine({originUrl})
  caller.peerURL=origin+'/htpiano'
  caller.onConsent=async ()=>'decline'
  turnSignal=signal
  try {
    await caller.loadTop()
    signal.throwIfAborted()
    allowedPeer=endpoint(origin).origin
    caller.runtimeAllowedPeers.add(allowedPeer)
    const chain=[RemoteRegistry.keyOf(caller.top.base,caller.top.network.name)]
    const peer=await caller.resolveRemote(allowedPeer+'/htpiano',chain,null,caller.top.manifest)
    signal.throwIfAborted()
    if (!peer.network.getAgentSpec(peer.network.findFrontMan()).tools.includes('website_list_tracks') ||
        !peer.manifest.actions?.agentTools?.includes('list_tracks')) throw Error('Library not advertised.')
    const read=caller.actions.entries.get(allowedPeer+'/htpiano#list_tracks')
    if (read?.availability!=='bridge' || read.effect!=='read') throw Error('Public library unavailable.')
    const response=await read.execute({}, {requestId:crypto.randomUUID(),signal,slyData:{}})
    if (!response?.ok || !Array.isArray(response.tracks)) throw Error('Library request failed.')
    return response.tracks.filter(item=>typeof item?.title==='string' && item.title.length<=180)
      .slice(0,100).map(({title,seconds,hasScore})=>({title,seconds:Number(seconds),hasScore:hasScore===true}))
  } finally {allowedPeer='';turnSignal=undefined}
}

export async function run(engine,message,peer,signal,localBudget,directPerformance,stream) {
  if (!engine) throw Error('Set an API key in AI model settings.')
  if (message.includes(engine.byokKey)) throw Error('Do not include an API key in chat.')
  if (turnSignal) throw Error('Another request is still active.')
  boundHistory(engine.history)
  engine.trace.events.length=0
  engine.trace.spans.clear()
  turnSignal=signal
  try {
    if (!peer) {
      engine.budget=localBudget
      try {
        if (!directPerformance) {
          engine.answerStream=stream
          engine.onAnswerDelta=stream?.delta
          return await engine.run(message)
        }
        // No runtime dialogue clock for a direct score; the task and stream budgets still apply.
        engine.beginScore=request=>localBudget.begin(null,request)
        signal.throwIfAborted()
        const answer=await directPerformance()
        signal.throwIfAborted()
        if (answer) engine.history.push({role:'user',content:message},{role:'assistant',content:answer})
        return answer
      }
      finally {
        engine.onAnswerDelta=engine.answerStream=undefined
        engine.beginScore=engine.budget=undefined
      }
    }
    // The visitor approved one exact network and the complete request. Use a
    // fresh registry, no conversation history, credentials or downstream context.
    const url=endpoint(peer)
    if (url.origin===location.origin || !/^[\w-]+$/.test(url.pathname.split('/').pop()))
      throw Error('Choose another origin and include the network name.')
    allowedPeer=url.origin
    const caller=new PianoEngine({originUrl:location.origin,byokKey:engine.byokKey,modelOverride:engine.modelOverride})
    caller.top=engine.top
    caller.userRouter=engine.userRouter
    caller.onConsent=async ()=>'decline'
    caller.runtimeAllowedPeers.add(allowedPeer)
    const execute=caller.actions.execute.bind(caller.actions)
    caller.actions.execute=async (plan,confirm,id)=>{
      signal.throwIfAborted()
      for (const {entry} of plan) {
        if (new URL(entry.base).origin!==allowedPeer || entry.availability!=='bridge')
          throw Error('Unapproved peer action.')
        entry.timeoutMs=Math.min(entry.timeoutMs,Math.max(1,budget.deadline-Date.now()))
      }
      return execute(plan,confirm,id)
    }
    const chain=[RemoteRegistry.keyOf(engine.top.base,engine.top.network.name)]
    const budget={remoteCalls:1,maxRemoteCalls:1,peerCalls:new Map(),maxCallsPerPeer:1,
      agentCalls:0,maxAgentCalls:24,deadline:Date.now()+90000}
    budget.clock=new DeadlineClock(budget)
    try {
      const session=await caller.resolveRemote(url.href,chain,null,engine.top.manifest)
      signal.throwIfAborted()
      // This fresh peer session has no top-level delta hook. Only its entry
      // agent may stream to the visitor, never a delegated agent or tool.
      if(stream){
        const chat=session.llm.chat.bind(session.llm)
        let entry
        session.llm.chat=async options=>{
          entry??=options.parentSpan
          if(!entry || entry!==options.parentSpan)return chat(options)
          const reply=completeReply(await chat({...options,onContentDelta:stream.delta}))
          if(reply.toolCalls.length)stream.reset()
          return reply
        }
      }
      const {result}=await session.invoke({user_message:{text:message}}, {chain,composition:budget})
      return result.text
    } finally { budget.clock.end() }
  } catch(error) {
    stream?.reset()
    throw error
  } finally { allowedPeer=''; turnSignal=undefined }
}
