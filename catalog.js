export const instruments = [
  {id:0, name:'Piano YC5', zh:'钢琴 YC5'},
  {id:16, name:'Piano FE.G200', zh:'钢琴 FE.G200'},
  {id:1, name:'Harpsichord', zh:'大键琴'},
  {id:2, name:'Marimba', zh:'马林巴'},
  {id:3, name:'Nylon guitar', zh:'尼龙弦吉他'},
]

export function schema(properties = {}) {
  return {type:'object', properties, required:Object.keys(properties), additionalProperties:false}
}

export const trackInput = schema({title:{type:'string', minLength:1, maxLength:180,
  description:'Exact title returned by list_tracks, without the .htkeys extension.'}})

export async function library() {
  const r = await fetch('/demos/index.json', {credentials:'omit', signal:AbortSignal.timeout(6000)})
  if (!r.ok) throw Error('Library unavailable')
  return (await r.json()).map(({name, seconds, score, notesPerSecond}) => ({
    title:name.slice(0,-7), seconds, hasScore:!!score, notesPerSecond,
  }))
}

export function publicReads(actions, bridge = false) {
  const policy = bridge ? {availability:'bridge', callerOrigins:['*']} : {}
  for (const [name,description,read] of [
    ['list_tracks','Read public performances and exact playback titles. Notes per second measures average note density, not BPM or mood.', async () => ({tracks:await library()})],
    ['list_instruments','Read the available instruments and their numeric IDs.', () => ({instruments})],
  ]) actions.register({name,description,effect:'read',inputSchema:schema(),...policy,
    execute:async () => ({ok:true,...await read()})})
}
