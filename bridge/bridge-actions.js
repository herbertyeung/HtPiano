import {publicReads,trackInput} from '../catalog.js'
import {pianoActions} from '../site-actions.js'

// The transport closes its disposable bridge popup after the receipt. Open a
// separate, persistent piano from a visitor click so playback survives it.
async function play(args,{callerOrigin,requestId}) {
  const signal = AbortSignal.timeout(85000)
  const main = document.createElement('main')
  main.style.cssText='font:16px/1.7 system-ui;color:#e1f4ff;background:#0c1c30;padding:8vw;min-height:100vh'
  document.body.style.margin='0'
  document.body.replaceChildren(main)
  const label = document.createElement('h2')
  label.textContent='HtPiano · '+args.title
  main.append(label,'Request from '+callerOrigin+'. Review playback on the piano. ')
  function ask(container, label) {
    return new Promise(resolve=>{
      const yes = container.ownerDocument.createElement('button')
      const no = container.ownerDocument.createElement('button')
      yes.textContent = label
      no.textContent = 'Cancel'
      for (const button of [yes,no]) {
        button.style.cssText='background:#88e7d2;color:#071626;padding:12px 18px;border:0;border-radius:10px;margin:10px;font:inherit;cursor:pointer'
        container.append(button)
      }
      yes.onclick = () => { yes.disabled=no.disabled=true; resolve(true) }
      no.onclick = () => resolve(false)
      signal.addEventListener('abort',()=>resolve(false),{once:true})
    })
  }
  if (!await ask(main,'Open piano')) return {ok:false,reason:'Cancelled'}
  const stage = window.open('/', '_blank')
  if (!stage) return {ok:false,reason:'Piano popup blocked'}
  stage.opener=null
  const wait = () => new Promise(resolve=>setTimeout(resolve,100))
  while (!signal.aborted && !stage.closed && !stage.document.getElementById('record')?.hasAttribute('aria-pressed')) await wait()
  if (signal.aborted || stage.closed) return {ok:false,reason:'Piano unavailable'}
  const doc = stage.document
  const player = pianoActions(doc, async ()=>{
    const dialog = doc.createElement('dialog')
    dialog.style.cssText='background:#0c1c30;color:#e1f4ff;border:1px solid #42627b;padding:24px;border-radius:18px;max-width:80vw'
    const title=doc.createElement('h2')
    title.textContent='Play “'+args.title+'”?'
    dialog.append(title,callerOrigin+' → '+location.origin,doc.createElement('br'))
    doc.body.append(dialog)
    dialog.showModal()
    try {
      return await Promise.race([ask(dialog,'Confirm playback'),new Promise(resolve=>{
        dialog.oncancel = () => resolve(false)
        stage.addEventListener('pagehide',()=>resolve(false),{once:true})
      })])
    } finally { dialog.remove() }
  })
  return player.write('play_track',args,{requestId,signal})
}

export function registerActions(actions) {
  publicReads(actions,true)
  // The local two-origin test is the only approved write caller so far.
  if (location.origin==='http://127.0.0.1:8080') {
    actions.register({name:'play_track',description:'Ask to play a public track in HtPiano.',
      effect:'write',availability:'bridge',confirmsInWindow:true,callerOrigins:['http://localhost:8081'],
      inputSchema:trackInput,execute:play})
  }
}
