// A local, non-exportable key per saved record. This protects against plaintext
// storage, not scripts running in the same browser profile and trusted origin.
const encoder=new TextEncoder()
const database='htpiano-ai-device-v1'

async function transaction(id,signal,mode,operation) {
  signal.throwIfAborted()
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(database,1)
    request.onupgradeneeded=()=>request.result.createObjectStore('profiles')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
  try {
    signal.throwIfAborted()
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('profiles',mode)
      const abort=()=>{try {tx.abort()} catch { /* already committed */ }}
      const done=()=>signal.removeEventListener('abort',abort)
      tx.onabort=()=>{done();reject(tx.error||signal.reason)}
      const request=operation(tx.objectStore('profiles'),id)
      tx.oncomplete=()=>{done();resolve(request.result)}
      signal.addEventListener('abort',abort,{once:true})
    })
  } finally {db.close()}
}

// Serialize migration, replacement and deletion across tabs. Only the opaque
// CryptoKey needs structured cloning; the encrypted profile lives in localStorage.
function withProfile(id,signal,action) {
  const name='htpiano.ai.v2.'+id
  return navigator.locks.request(name,{signal},()=>action(name))
}
const pack=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)))
const unpack=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
const record=(iv,sealed)=>JSON.stringify({iv:pack(iv),sealed:pack(sealed)})

export function storeDevice(id,profile,signal) {
  return withProfile(id,signal,async name=>{
    const row=await transaction(id,signal,'readonly',(store,k)=>store.get(k))
    const key=row?.key ?? await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const bytes=encoder.encode(JSON.stringify(profile))
    try {
      const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},key,bytes)
      if (!row) await transaction(id,signal,'readwrite',(store,k)=>store.add({key},k))
      signal.throwIfAborted()
      localStorage.setItem(name,record(iv,sealed))
      if (row?.sealed) await transaction(id,signal,'readwrite',(store,k)=>store.put({key},k))
    } finally {bytes.fill(0)}
  })
}

export function readDevice(id,signal) {
  return withProfile(id,signal,async name=>{
    const row=await transaction(id,signal,'readonly',(store,k)=>store.get(k))
    if (!row) return null
    const item=localStorage.getItem(name)
    if (item===null && !row.sealed) return null
    const saved=item===null?null:JSON.parse(item)
    const iv=saved?unpack(saved.iv):row.iv
    const sealed=saved?unpack(saved.sealed):row.sealed
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)},row.key,sealed)
    const bytes=new Uint8Array(data)
    try {
      signal.throwIfAborted()
      const {url,model,secret}=JSON.parse(new TextDecoder().decode(bytes))
      if (row.sealed) {
        // Previous releases kept the entire envelope in IndexedDB. Retire it
        // only after authenticating and successfully storing the local copy.
        if (item===null) localStorage.setItem(name,record(iv,sealed))
        await transaction(id,signal,'readwrite',(store,k)=>store.put({key:row.key},k))
      }
      return {url,model,secret}
    } finally {bytes.fill(0)}
  })
}

export function eraseDevice(id,signal) {
  return withProfile(id,signal,async name=>{
    await transaction(id,signal,'readwrite',(store,k)=>store.delete(k))
    localStorage.removeItem(name)
  })
}
