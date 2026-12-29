import {readDevice,storeDevice,eraseDevice} from './device-vault.js'
import {inlineChoice} from './inline-choice.js'
import {endpoint} from './agent-engine.js'
import {mountModelPicker} from './model-picker.js'

const presets={
  otari:'https://api.otari.ai/api/v1',openai:'https://api.openai.com/v1',
  openrouter:'https://openrouter.ai/api/v1',deepseek:'https://api.deepseek.com/v1',
}
// Don't infer public reachability from a DNS suffix. Unlisted proxies stay page-only.
const reviewed=new Set(['https://api.groq.com/openai/v1','https://api.mistral.ai/v1',
  'https://api.together.xyz/v1','https://dashscope.aliyuncs.com/compatible-mode/v1'])

export function preference(router,model,keys=[]) {
  if (typeof router!=='string' || typeof model!=='string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(model) || /(^|\/)(sk-|AIza|sb_|ghp_|Bearer|eyJ)/i.test(model) ||
      keys.some(key=>key && (model.includes(key)||router.includes(key)))) throw Error('Invalid preference')
  const url=endpoint(router).href.replace(/\/$/,'')
  if (url!==router.replace(/\/$/,'')) throw Error('Noncanonical URL')
  const provider=Object.keys(presets).find(name=>presets[name]===url)
  if (provider) return {provider,model,endpoint:null}
  if (!reviewed.has(url)) throw Error('Page only')
  return {provider:'custom',model,endpoint:url}
}

function cloudAddress(row) {
  const url=row.provider==='custom'?row.endpoint:presets[row.provider]
  const checked=preference(url,row.model)
  if (checked.provider!==row.provider || checked.endpoint!==row.endpoint) throw Error('Bad preferences')
  return url
}

export function mountPreferences({key,t,reset,activeKey,activeURL,login,logout,activate,onScope,showSettings}) {
  const el=id=>document.getElementById(id)
  const box=el('sync'),router=el('router'),model=el('model'),form=el('setup')
  let access,dirty=false,pending=false,writing=false,notice=[],scope,life=new AbortController()
  const controls=[],labels=[]
  const device=document.createElement('div')
  device.className='deviceOptions'
  device.hidden=true
  const rememberAddress=option('rememberAddress','在本机记住地址和模型','Remember URL and model here')
  const remember=option('rememberKey','在此浏览器记住 API Key（仅限私人设备）','Remember API key in this browser (private devices only)')
  remember.onchange=()=>{if (remember.checked) rememberAddress.checked=true;render()}
  rememberAddress.onchange=()=>{if(!rememberAddress.checked) remember.checked=false;render()}
  const service=el('service'),known=new Map()
  const pianist=!!service && !document.body.hasAttribute('data-guest')
  if(pianist){
    rememberAddress.defaultChecked=remember.defaultChecked=true
    const help=document.createElement('small')
    help.id='deviceHelp'
    labels.push([help,'API Key 仅在本机浏览器加密保存，不会同步到云端。取消勾选后，仅在当前页面使用。',
      'Your API key is saved encrypted in this browser only, never synced to the cloud. Uncheck to use it on this page only.'])
    device.append(help)
  }
  let draft
  const currentAddress=()=>router.value.trim().replace(/\/$/,'')
  const currentService=()=>Object.keys(presets).find(name=>presets[name]===currentAddress())||'custom'
  const sameEndpoint=()=>!!activeURL && activeURL()===currentAddress() && !!activeKey()
  // An unapplied draft can only reuse the active key for the exact same URL.
  const connection=()=>({url:currentAddress(),secret:key.value.trim() || (sameEndpoint()?activeKey():'')})
  const picker=pianist?mountModelPicker({model,router,key,t,connection,known,
    enabled:()=>!life.signal.aborted}):null
  function reflectConnection(){
    if(!service)return
    service.value=currentService()
    key.required=!sameEndpoint()
    key.placeholder=key.required?'API key':t('留空沿用当前地址的密钥','Leave blank to keep this key')
    picker?.render()
  }
  function rememberModel(name){
    if(!service)return
    const address=activeURL()
    if(!known.has(address))known.set(address,new Set())
    known.get(address).add(name)
    beginDraft()
  }
  function beginDraft(){
    draft={url:router.value,model:model.value,address:rememberAddress.checked,key:remember.checked,dirty}
    reflectConnection()
  }
  function restoreRetention(address,secret){
    rememberAddress.checked=address
    remember.checked=secret
    // Back restores the connection draft, not a previous owner's consent.
    if(draft)Object.assign(draft,{address,key:secret})
  }
  function cancelDraft(){
    picker?.reset()
    cancelDecision()
    key.value=''
    if(!draft)return
    router.value=draft.url
    model.value=draft.model
    rememberAddress.checked=draft.address
    remember.checked=draft.key
    dirty=draft.dirty
    draft=undefined
    reflectConnection()
    say()
  }
  if(service){
    for(const [id,label] of Object.entries({otari:'Otari',openai:'OpenAI',openrouter:'OpenRouter',deepseek:'DeepSeek',custom:'Custom'}))
      service.add(new Option(label,id))
    service.onchange=()=>{
      // Keyboard and form-fill clients can reselect the current provider.
      if(service.value===currentService())return
      router.value=presets[service.value]||''
      model.value=''
      router.dispatchEvent(new Event('input',{bubbles:true}))
      ;(router.value?model:router).focus()
    }
    router.addEventListener('input',()=>{key.value='';reflectConnection()})
  }
  const anchor=form.querySelector('[data-agent-check="key-save"]')
  const actions=anchor.closest('.row')||anchor
  actions.before(device)
  function option(id,cn,en) {
    const label=document.createElement('label'),input=document.createElement('input'),span=document.createElement('span')
    input.type='checkbox'
    input.id=id
    label.append(input,span)
    labels.push([span,cn,en])
    device.append(label)
    return input
  }
  function button(id,cn,en,action,guest=false) {
    const b=document.createElement('button')
    b.type='button'
    b.id=id
    b.onclick=action
    controls.push({b,cn,en,guest})
    box.append(b)
  }
  button('syncLogin','登录以同步偏好','Sign in to sync preferences',login,true)
  button('syncSave','保存到账户','Save to account',()=>perform('save'))
  button('syncLoad','恢复云端偏好','Restore',()=>perform('load'))
  button('forgetDevice','清除本机设置和密钥','Forget on this device',()=>perform('forget'))
  button('syncDelete','删除云端偏好','Delete cloud preferences',()=>perform('delete'))
  if (logout) button('syncLogout','退出登录','Sign out',logout)
  const decision=document.createElement('div')
  decision.id='syncDecision'
  decision.className='inlineChoice'
  decision.hidden=true
  decision.setAttribute('aria-live','polite')
  const prompt=document.createElement('p'),row=document.createElement('div')
  row.className='row'
  for (const [value,cn,en] of [['no','取消','Cancel'],['yes','确认','Confirm']]) {
    const b=document.createElement('button')
    b.type='button'
    b.value=value
    labels.push([b,cn,en])
    row.append(b)
  }
  decision.append(prompt,row)
  box.append(decision)
  const cancelDecision=()=>{if (!decision.hidden) row.querySelector('[value=no]').click()}
  form.addEventListener('input',cancelDecision)
  form.addEventListener('submit',cancelDecision)
  el('forget').addEventListener('click',()=>{cancelDecision();picker?.reset()})
  el('settings').addEventListener('click',cancelDecision)
  const output=document.createElement('output')
  output.id='syncStatus'
  output.setAttribute('role','status')
  box.append(output)
  function render() {
    if(service){
      service.querySelector('[value=custom]').textContent=t('自定义 / 本地代理','Custom / local proxy')
      reflectConnection()
      el('forget').hidden=!activeKey() && !key.value
    }
    anchor.textContent=access && rememberAddress.checked ?
      t('应用并保存到本机','Apply & save locally'):t('应用到本页','Apply to this page')
    for (const [label,cn,en] of labels) label.textContent=t(cn,en)
    for (const {b,cn,en,guest} of controls) {
      b.hidden=guest===!!access || (guest && pianist && !window.frameElement?.cloudEnabled)
      b.disabled=(pending || writing) && b.id!=='syncLogout'
      b.textContent=t(cn,en)
    }
    output.textContent=notice.length?t(...notice):''
    if(pianist) {
      el('guestPrivacy').hidden=!!access
      el('memberPrivacy').hidden=!access
    }
  }
  function say(...value) {notice=value;render()}
  new MutationObserver(render).observe(document.documentElement,{attributeFilter:['lang']})
  if(pianist)window.frameElement?.addEventListener('account-ready',render)
  form.addEventListener('input',event=>{
    if(event.target===service || event.target.id==='foldPanel')return
    dirty=true
    if(!pending && notice.length)say()
  })

  function checkProfile(profile) {
    const {url,model,secret}=profile
    if (typeof url!=='string'||typeof secret!=='string'||typeof model!=='string'||
        !model || model.length>120 || url.length>512 || secret.length>4096 ||
        (secret && (url.includes(secret)||model.includes(secret))))
      throw Error(t('请检查模型、地址和密钥。','Check model, URL and key.'))
    endpoint(url)
  }
  async function submit(e) {
    e.preventDefault()
    if (writing) return
    picker?.reset()
    const {signal}=life
    const profile={...connection(),model:model.value.trim()}
    const saveHere=access && rememberAddress.checked,saveKey=saveHere && remember.checked
    if (saveHere) {writing=true;render()}
    dirty=true
    let applied=false
    try {
      if (saveHere) checkProfile(profile)
      if (!await activate(profile,false)) return
      signal.throwIfAborted()
      applied=true
      rememberModel(profile.model)
      if (!saveHere) return say('已应用到本页。','Applied to this page.')
      const id=await access.deviceScope()
      signal.throwIfAborted()
      await storeDevice(id,{...profile,secret:saveKey?profile.secret:''},signal)
      signal.throwIfAborted()
      scope=id
      onScope?.(id)
      say('已加密保存到本浏览器，密钥未同步到云端。','Applied and encrypted on this device.')
    } catch {
      if (signal.aborted) return
      if(showSettings)showSettings()
      else form.hidden=false
      say(...(applied?['本页已应用，但本机保存失败。','Applied to page. Device save failed.']:
        ['请检查地址、模型和密钥。','Check URL, model and key.']))
    } finally {
      if (saveHere && !signal.aborted) {writing=false;render()}
    }
  }
  form.onsubmit=submit

  async function load(api,signal,auto) {
    dirty=auto && dirty
    const [remote,local]=await Promise.allSettled([api.read(),auto?api.deviceScope().then(async id=>{
      signal.throwIfAborted()
      scope=id
      onScope?.(id)
      return readDevice(id,signal)
    }):null])
    signal.throwIfAborted()
    if (remote.reason===401 || local.reason===401) throw 401
    const row=remote.value,profile=local.value
    if (profile) checkProfile(profile)
    const address=row && cloudAddress(row)
    // A device-specific proxy takes precedence. A changed cloud URL never gets an old key.
    const useLocal=profile && (!address || address===profile.url ||
      !Object.values(presets).includes(profile.url) && !reviewed.has(profile.url))
    // Guest edits affect the URL/model only. Resolve the account's device
    // choice even when those edits prevent restoring the connection itself.
    if(auto && pianist){
      const fresh=local.status==='fulfilled' && !profile
      const same=useLocal && (!dirty || currentAddress()===profile.url)
      restoreRetention(fresh || !!useLocal,fresh || !!(same && profile.secret))
    }
    if (dirty && (row || profile)) return say('已保留本页输入。','Kept your edits.')
    if (!useLocal && !row) {
      if (remote.status==='rejected' || local.status==='rejected') throw Error('Load failed')
      return say('此站尚无云端偏好。','No preferences saved for this site.')
    }
    picker?.reset()
    reset(false)
    router.value=useLocal?profile.url:address
    model.value=useLocal && address!==profile.url?profile.model:row.model
    // Teacher Studio keeps both device options opt-in.
    if(!pianist)restoreRetention(!!useLocal,!!(useLocal && profile.secret))
    if(service)beginDraft()
    const details=form.querySelector('details')
    if (details) details.open=true
    if (useLocal && profile.secret) {
      // Do not put the restored secret into the DOM or start a model request.
      if (model.value.includes(profile.secret)) throw Error('Invalid model')
      if (await activate({...profile,model:model.value},true)) {
        signal.throwIfAborted()
        rememberModel(model.value)
        return say('已恢复本机设置，尚未调用模型。','Device settings restored. No model request sent.')
      }
      return
    }
    say('已恢复偏好，请输入本页密钥。','Restored. Enter a key for this page.')
  }
  async function perform(action,auto=false) {
    if (!access || pending || writing) return
    const api=access,{signal}=life
    let value
    if (action==='save') {
      try { value=preference(router.value.trim(),model.value.trim(),[key.value.trim(),activeKey()]) }
      catch {
        return say('仅限本页或本机：请检查模型名，或勾选“在本机记住地址和模型”后应用。',
          'Page only or local. Check model name or remember settings on this device.')
      }
    }
    const question=action==='delete'?t('删除本站的云端偏好？本机设置不变。','Delete cloud preferences? Device settings stay.')
      :action==='forget'?t('清除本站的本机设置和密钥？本地对话与乐谱保留。','Forget device settings and key? Local chats and scores stay.')
      :action==='load' && !auto && (dirty || key.value || activeKey())?
        t('替换本页设置并清除密钥？','Replace page settings and clear the key?'):''
    pending=true
    try {
      if (question) {
        prompt.textContent=question
        say()
        if (!await inlineChoice(decision,signal) || signal.aborted) return
      }
      say('正在同步…','Syncing…')
      if (action==='load') await load(api,signal,auto)
      else if (action==='save') {
        await api.save(value)
        if (!signal.aborted) say('已保存地址与模型，密钥未上传。','URL and model saved. Key not uploaded.')
      } else if (action==='forget') {
        const id=scope||await api.deviceScope()
        await eraseDevice(id,signal)
        signal.throwIfAborted()
        clearDevice()
        if ('BroadcastChannel' in window) {
          const channel=new BroadcastChannel('htpiano-device-clear')
          channel.postMessage(id)
          channel.close()
        }
      } else {
        await api.remove()
        if (!signal.aborted) say('云端偏好已删除。','Cloud preferences deleted.')
      }
    } catch(error) {
      if (signal.aborted) return
      if (error===401) {
        session(null,false)
        say('会话已失效，请重新登录。','Session expired. Sign in again.')
      } else if (action==='save') say('云端保存失败，本页不变。请重试。','Cloud save failed. Page unchanged. Retry.')
      else if (action==='forget') say('本机清除失败，请重试。','Could not clear device settings. Retry.')
      else say('同步失败，请重试。','Sync failed. Retry.')
    } finally {
      if (!signal.aborted) {
        if(auto)device.hidden=false
        pending=false
        render()
      }
    }
  }
  function invalidate() {
    picker?.reset()
    known.clear()
    draft=undefined
    life.abort()
    life=new AbortController()
    pending=writing=false
  }
  function clearDevice() {
    invalidate()
    reset(false)
    form.reset()
    restoreRetention(false,false)
    device.hidden=!access
    dirty=true
    say('已清除本机设置与密钥。','Device settings and key cleared.')
  }
  if ('BroadcastChannel' in window) {
    const channel=new BroadcastChannel('htpiano-device-clear')
    channel.onmessage=e=>{if (scope && e.data===scope) clearDevice()}
  }
  function session(next,initial) {
    invalidate()
    scope=undefined
    if (!initial) {
      const draft=!access && next && dirty && (router.value!==router.defaultValue || model.value!==model.defaultValue)
      reset(true)
      if (!draft) form.reset()
      dirty=!!draft
    }
    access=next
    onScope?.(next?null:'guest')
    box.hidden=false
    // Until the device read completes, Apply is strictly page-only.
    if(access && pianist)restoreRetention(false,false)
    device.hidden=!access || pianist
    if(service && !form.hidden)beginDraft()
    say()
    if (access) void perform('load',true)
  }
  if(service)render()
  return {session,say,beginDraft,cancelDraft}
}
