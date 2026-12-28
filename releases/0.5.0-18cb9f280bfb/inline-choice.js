// Keep sensitive decisions beside the originating controls. Never auto-accept
// on timeout, identity change, an edit to the pending settings, or Escape.
export function inlineChoice(box,signal) {
  if (!box.hidden || signal.aborted) return false
  const yes=box.querySelector('button[value=yes]'),no=box.querySelector('button[value=no]')
  return new Promise(resolve=>{
    const cancel=()=>finish(false)
    const escape=e=>{
      if (e.key!=='Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
    function finish(accepted) {
      signal.removeEventListener('abort',cancel)
      document.removeEventListener('keydown',escape,true)
      yes.onclick=no.onclick=null
      box.hidden=true
      resolve(accepted && !signal.aborted)
    }
    yes.onclick=()=>finish(true)
    no.onclick=cancel
    signal.addEventListener('abort',cancel,{once:true})
    document.addEventListener('keydown',escape,true)
    box.hidden=false
    box.scrollIntoView({block:'nearest'})
  })
}
