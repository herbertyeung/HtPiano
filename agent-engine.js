import {Engine} from './runtime/engine.js'
import {DeadlineClock} from './runtime/runner.js'
import {RemoteRegistry} from './runtime/remote.js'
import {setActionWindowPrompt} from './runtime/action-transport.js'

export function endpoint(value) {
  const u=new URL(value)
  if (u.username || u.password || u.search || u.hash ||
      (u.protocol!=='https:' && !(u.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname))))
    throw Error('Use an HTTPS URL without credentials, query or fragment.')
  return u
}

export function checkGraph(network,entry) {
  const names=network.config.tools.map(t=>t.name)
  if (!entry.front_man || entry.front_man!==network.findFrontMan() || !names.includes(entry.front_man))
    throw Error('Invalid front agent.')
  if (new Set(names).size!==names.length) throw Error('Duplicate agent.')
  for (const t of network.config.tools) {
    if (t.class || t.code || (t.toolbox && (!t.name.startsWith('website_') || t.toolbox!==t.name)))
      throw Error('Executable peer tools are disabled.')
    for (const ref of t.tools || []) {
      if (typeof ref!=='string' || !names.includes(ref)) throw Error('Missing tool or unapproved external hop.')
    }
  }
}

// Runs in the panel's own document. Restrict only this realm, never the piano's
// fetch, login, feedback or audio traffic. No BYOK profile storage or cookies.
const request = globalThis.fetch.bind(globalThis)
let selected='', allowedPeer='', turnSignal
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
    const close=()=>{
      dialog.remove()
      stop.removeEventListener('abort',close)
      reject(Error('Bridge request cancelled or timed out.'))
    }
    open.onclick=()=>{
      const popup=window.open(url,'_blank','popup,width=700,height=650')
      if (!popup) { open.textContent='Allow popups, then try again';return }
      stop.removeEventListener('abort',close)
      dialog.remove()
      resolve(popup)
    }
    dialog.oncancel=cancel.onclick=close
    stop.addEventListener('abort',close,{once:true})
    dialog.append('Continue at '+origin+' to review this request.',document.createElement('br'),cancel,open)
    document.body.append(dialog)
    dialog.showModal()
  })
})
if (typeof window!=='undefined') window.fetch = (input, options={}) => {
  const u=new URL(input,location.href)
  const post=options.method==='POST'
  if (post) {
    if (!selected || u.href!==selected+'/chat/completions') throw Error('Unselected model endpoint.')
  } else {
    if (new Headers(options.headers).has('Authorization')) throw Error('Credential on public request.')
    if (u.origin!==location.origin && u.origin!==allowedPeer) throw Error('Origin not approved.')
  }
  return request(u,{...options,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([options.signal,turnSignal,AbortSignal.timeout(post?90000:10000)].filter(Boolean))})
}

class PianoEngine extends Engine {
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
    checkGraph(result.network,entry)
    return result
  }
}

export async function connect(router,model,key) {
  const url=endpoint(router).href.replace(/\/$/,'')
  if (!key || key==='demo' || !model || model.includes(key) || router.includes(key)) throw Error('Check model name and API key.')
  // Compile the top site before applying an override. This avoids the reference
  // engine's optional probe for a mock manifest on a custom provider.
  const engine=new PianoEngine({originUrl:location.origin,byokKey:key,modelOverride:model})
  engine.onConsent=async ()=>'decline'
  await engine.loadTop()
  engine.userRouter.baseUrl=engine.top.llm.baseUrl=selected=url
  engine.routerOverride=url
  return engine
}

export async function run(engine,message,peer,signal) {
  if (!engine) throw Error('Set an API key in AI model settings.')
  if (message.includes(engine.byokKey)) throw Error('Do not include an API key in chat.')
  engine.trace.events.length=0
  engine.trace.spans.clear()
  turnSignal=signal
  try {
    if (!peer) return await engine.run(message)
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
      const {result}=await session.invoke({user_message:{text:message}}, {chain,composition:budget})
      return result.text
    } finally { budget.clock.end() }
  } finally { allowedPeer=''; turnSignal=undefined }
}
