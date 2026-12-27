import {aiZh,aiEn} from './assistant-name.js'
import {canUsePianist} from './member.js'

if(canUsePianist(window.frameElement)){
  await import('./assistant.js')
  if(canUsePianist(window.frameElement)){
    document.body.hidden=false
    window.frameElement.dispatchEvent(new Event('pianist-ready'))
  }
}else if(window===parent){
  location.replace('/#pianist')
}else{
  // An old cached piano shell may still embed the unversioned URL.
  const open=document.createElement('a')
  open.target='_top'
  open.href='/#pianist'
  open.textContent=`登录使用 ${aiZh} · Sign in to ${aiEn}`
  document.body.replaceChildren(open)
  document.body.hidden=false
}
