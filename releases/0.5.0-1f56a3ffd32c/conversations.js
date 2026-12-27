// Commit messages and the selected original scores together. Credentials,
// tool payloads, approvals and live playback state never belong in this record.
const valid=m=>m && ['visitor','answer'].includes(m.kind) &&
  typeof m.text==='string' && m.text.length<=16000 && typeof m.route==='string'
const routeOf=engine=>engine?.chatRoute||''
export function conversations(store,warn,recovered) {
  let prefix='',id='',messages=[],version='',scores=[],dirty=false
  const blank=()=>{id=crypto.randomUUID();messages=[];version='';scores=[];dirty=false}
  function read(key){
    const raw=store().getItem(prefix+key)
    if(!raw)return null
    const data=JSON.parse(raw)
    if(!Array.isArray(data.messages)||data.messages.length>60||!data.messages.every(valid)||
      typeof data.version!=='string'||!Number.isFinite(data.time))throw Error('Invalid history')
    return data
  }
  function list(){
    if(!prefix)return []
    const items=[]
    try {
      for(const name of Object.keys(store())){
        if(!name.startsWith(prefix))continue
        const key=name.slice(prefix.length)
        if(!/^[a-f0-9-]{36}$/.test(key))continue
        try {
          const entry=read(key)
          if(entry)items.push({id:key,time:entry.time,title:entry.messages.find(m=>m.kind==='visitor')?.text.slice(0,36),count:entry.scores?.length||0})
        } catch {warn()}
      }
    } catch {warn()}
    return items.sort((a,b)=>b.time-a.time)
  }
  function activate(key,item){
    id=key
    messages=item.messages
    scores=item.scores??[]
    version=item.version
    dirty=false
    recovered?.()
  }
  // localStorage cannot write both keys atomically. Stage the new record,
  // publish its id, then (and only then) leave the current workspace.
  function write(key,nextMessages,nextScores){
    const item={time:Date.now(),messages:nextMessages,version:crypto.randomUUID(),scores:nextScores}
    const db=store(),raw=JSON.stringify(item)
    db.setItem(prefix+key,raw)
    try {
      db.setItem(prefix+'active',key)
    } catch(error) {
      // An edit already reached disk: a retry must not fork it. Only discard
      // our own uncommitted new record, never a newer edit from another tab.
      if(key===id)version=item.version
      else if(db.getItem(prefix+key)===raw && db.getItem(prefix+'active')!==key)db.removeItem(prefix+key)
      throw error
    }
    activate(key,item)
  }
  function save(){
    dirty=true
    if(!prefix){warn();return false}
    try {
      // A second tab may have continued this conversation. Fork the local
      // branch, rather than overwriting its new messages.
      const key=version && read(id)?.version!==version?crypto.randomUUID():id
      write(key,messages,scores)
    } catch {warn();return false}
    return true
  }
  // Temporary scores stay in the workspace, keyed by chat id. Before leaving
  // an otherwise unsaved chat, persist just an empty entry to navigate back to.
  function flush(hasLocalScore=false){
    if(dirty || (hasLocalScore && !version))return save()
    return true
  }
  function select(key,hasLocalScore=false) {
    if(!flush(hasLocalScore))return false
    try {
      if(!prefix || !/^[a-f0-9-]{36}$/.test(key))return false
      const item=read(key)
      if(!item)return false
      const db=store()
      if(db.getItem(prefix+'active')!==key)db.setItem(prefix+'active',key)
      activate(key,item)
      return true
    } catch {warn();return false}
  }
  return {
    list,select,flush,
    get scores(){return scores},
    get dirty(){return dirty},
    saveScores(value){
      if(!prefix){warn();return false}
      scores=value
      return save()
    },
    get id(){return id},
    get messages(){return messages},
    bind(scope){
      const next=scope?'htpiano.pianist.chat.v1.'+scope+'.':''
      if(next===prefix)return false
      prefix=next
      blank()
      if(prefix)try {
        if(!select(store().getItem(prefix+'active')))select(list()[0]?.id)
      } catch {warn()}
      return true
    },
    start(hasLocalScore=false){
      if(!flush(hasLocalScore))return false
      if(!messages.length && !scores.length && !hasLocalScore)return true
      try {write(crypto.randomUUID(),[],[])}
      catch {warn();return false}
      return true
    },
    append(kind,line,engine){
      if(!line)return
      if(!prefix)return warn()
      if(engine?.byokKey && String(line).includes(engine.byokKey))return
      const text=String(line).slice(0,16000)
      messages.push({kind,text,route:routeOf(engine)})
      if(messages.length>60)messages.shift()
      save()
    },
    restore(engine){
      if(!engine)return
      engine.resetHistory()
      const route=routeOf(engine)
      let question
      for(const m of messages){
        if(m.kind==='visitor')question=m
        else {
          if(route && question?.route===route && m.route===route &&
            !question.text.includes(engine.byokKey) && !m.text.includes(engine.byokKey))
            engine.history.push({role:'user',content:question.text},{role:'assistant',content:m.text})
          question=undefined
        }
      }
    },
  }
}
