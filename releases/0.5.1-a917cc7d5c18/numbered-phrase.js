// In prose, offer just one unambiguous line. Only a visitor's notation-only
// message can queue multiple lines; never add material that is not present.
function lineText(s) {
  return s.trim().replace(/^(?:简谱|数字谱|jianpu)\s*[:：]\s*/i,'')
    .replace(/^(?:\*\*|`)(.+)(?:\*\*|`)$/,'$1')
}
export function numberedPhrase(text,tonic=60) {
  const lines=text.split(/\r?\n/).map(lineText)
    .filter(s=>/^[0-7][0-7\s|｜—–-]*$/.test(s))
  if (lines.length!==1) return null
  return parseLine(lines[0],tonic)
}

export function suppliedLines(text,tonic=60) {
  const lines=text.trim().split(/\r?\n/).map(lineText).filter(Boolean)
  if (!lines.length || lines.length>8) return null
  const parsed=lines.map(line=>parseLine(line,tonic))
  return parsed.every(Boolean)?parsed:null
}

function parseLine(line,tonic) {
  // Accept a missing space between two digits in otherwise separated notes.
  // Don't turn dates, identifiers or unseparated strings of digits into music.
  const groups=line.replace(/[|｜]/g,' ').trim().split(/\s+/)
  if (groups.length<3 || groups.some(g=>!/^([0-7]{1,2})?[—–-]*$/.test(g))) return null
  const tokens=groups.join('').replace(/[—–]/g,'-')
  if (tokens.length>60) return null
  const notes=[]
  let held
  for (const [i,v] of Array.from(tokens).entries()) {
    if (v==='-') {
      if (!held) return null
      held.durationMs+=500
    } else if (v==='0') held=null
    else {
      const midi=tonic+[0,2,4,5,7,9,11][Number(v)-1]
      held={midi,startMs:i*500,durationMs:500,velocity:84,hand:'right'}
      notes.push(held)
    }
  }
  return notes.length>=3?{notes}:null
}

export function requestsContinue(text) {
  return /^(?:请?继续(?:弹奏|演奏|弹|播放)?|接着弹|下(?:一)?句|continue|resume|next (?:line|phrase))[吧。！.!]?$/i.test(text.trim())
}

export function requestsPhrase(text) {
  const words=text.trim().replace(/[，,。.!！?？\s]/g,'')
  return /^(?:好[的啊呀]?|可以|行)?(?:请|麻烦)?(?:你来|你|给我|帮我)?(?:弹奏|弹|演奏|示范|播放)(?:一下|一遍|这句|这一句|这段|刚才那句|给我听)?[吧啊呀]?$/.test(words) ||
    /^(?:yes|ok|okay)?(?:please)?(?:play|demonstrate)(?:it|that|this|thatphrase|thisphrase)(?:please)?$/i.test(words)
}
