import {readMeasures} from './read-sheet.js'
import {library} from './catalog.js'

const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

export function matchScores(query,editions,tracks) {
  const key=normalize(query)
  const matches=[]
  if (!key) return matches
  for (const {aliases,sha256,...entry} of editions) {
    const titles=[entry.title,entry.english,...aliases].map(normalize)
    const exact=titles.includes(key)
    if (exact || (key.length>=2 && titles.some(t=>t.includes(key))))
      matches.push({...entry,kind:'edition',exact})
  }
  for (const {title,seconds,hasScore} of tracks) {
    const name=normalize(title)
    if (hasScore && (name===key || (key.length>=2 && name.includes(key))))
      matches.push({kind:'track',title,seconds,exact:name===key})
  }
  return matches.sort((a,b)=>Number(b.exact)-Number(a.exact)).slice(0,10)
}

// Image recognition sees only public book pages. The action result contains
// metadata, not image data, key events, private filenames or account details.
export async function searchScores(query,signal,findPrinted) {
  const response=await fetch('/scores/index.json',{signal,credentials:'omit',redirect:'error'})
  if (!response.ok) throw Error('Complete score index unavailable.')
  const editions=await response.json()
  const tracks=await library()
  signal.throwIfAborted()
  const matches=matchScores(query,editions,tracks)
  const allowed=new Map()
  for (const match of matches) {
    if (match.exact && match.kind==='edition') allowed.set(match.id,editions.find(e=>e.id===match.id))
  }
  if (findPrinted && !matches.some(m=>m.exact && m.kind==='edition') && normalize(query).length>=2) {
    const entry=await findPrinted(query,signal)
    if (entry) {
      allowed.set(entry.id,entry)
      const {book,query:lookup,...info}=entry
      matches.unshift({...info,kind:'edition',exact:true,sightReading:true})
    }
  }
  return {matches,allowed}
}

export async function readEdition(entry,signal) {
  if (!entry || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(entry.id)) throw Error('Search for this exact edition first.')
  if (entry.book) throw Error('Scanned sheets require the live reader.')
  const response=await fetch('/scores/'+entry.id+'.json',{signal,credentials:'omit',redirect:'error'})
  if (!response.ok) throw Error('Score could not be loaded.')
  const bytes=await response.arrayBuffer()
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  signal.throwIfAborted()
  if (Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')!==entry.sha256)
    throw Error('Score does not match its catalog entry.')
  return readMeasures(entry.id,JSON.parse(new TextDecoder().decode(bytes))).notes
}
