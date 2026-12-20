import { eventLimit, Op, rate,                                  } from './engine046.js'

export class Recorder {
                   take      
                   start        
                   held = [new Set        (), new Set        ()]
                   faces = [new Set        (), new Set        ()]
                   tails = [0, 0]
          sounded = false

  constructor(start        , octave        , banks          , tuning = 0, metronome                   ) {
    this.start = start
    this.take = { duration: 0, octave, tuning, keys: [], events: [] }
    if (metronome) this.take.metronome = { ...metronome }
    this.add(start, Op.instrument, 0, banks[0])
    this.add(start, Op.instrument, 1, banks[1])
  }

  frame(now        ) { return Math.round((now - this.start) * rate) }
  get full() { return this.take.events.length >= eventLimit }

  add(now        , op        , hand      , value        , velocity = 0) {
    if (this.full) return
    const frame = this.frame(now)
    const notes = this.held[hand]
    if (op === Op.on) {
      this.sounded = true
      notes.add(value)
    } else if (op === Op.off && notes.delete(value)) {
      this.tails[hand] = frame + rate / 4
    } else if (op === Op.cut || op === Op.instrument) {
      const end = frame + rate / 200
      this.tails[hand] = notes.size ? end : Math.min(this.tails[hand], end)
      notes.clear()
    } else if (op === Op.down) this.faces[hand].add(value)
    else if (op === Op.up) this.faces[hand].delete(value)
    this.take.events.push({ frame, op, hand, value, velocity })
  }

  finish(now        ) {
    if (!this.sounded) return
    const frame = this.frame(now)
    for (const hand of [0, 1]         ) {
      for (const value of this.faces[hand]) this.take.events.push({ frame, op: Op.up, hand, value, velocity: 0 })
      for (const value of this.held[hand]) {
        this.take.events.push({ frame, op: Op.off, hand, value, velocity: 0 })
        this.tails[hand] = frame + rate / 4
      }
    }
    this.take.duration = Math.max(1, frame, ...this.tails)
    return this.take
  }
}

                                                


export function metronome(audio, message) {
  const button = document.getElementById('metro') 
  const toggle = document.getElementById('toggleClick')                     
  const tempo = document.getElementById('tempo')                    
  const slower = document.getElementById('slower')                     
  const faster = document.getElementById('faster')                     
  const beats = document.querySelectorAll('#beats i')
  let enabled = false
  let bpm = 120

  audio.onBeat = beat => {
    const running = audio.playbackMetronome?.enabled ?? enabled
    beats.forEach((dot, index) => dot.classList.toggle('lit', running && index + 1 === beat))
    button.classList.toggle('downbeat', running && beat === 1)
    if (!beat) refresh()
  }

  function refresh() {
    const playback = audio.playbackMetronome
    const running = playback?.enabled ?? enabled
    const shown = playback?.bpm ?? bpm
    document.getElementById('bpm') .textContent = String(shown)
    tempo.value = String(shown)
    tempo.style.setProperty('--fill', (shown - 40) / 2 + '%')
    tempo.disabled = !!playback
    toggle.disabled = !!playback
    slower.disabled = !!playback || bpm <= 40
    faster.disabled = !!playback || bpm >= 240
    button.classList.toggle('running', running)
    toggle.setAttribute('aria-pressed', String(running))
    message(toggle, running ? '停止节拍' : '开始节拍')
  }

  function change(value        ) {
    bpm = Math.max(40, Math.min(240, value))
    refresh()
  }
  tempo.oninput = () => change(tempo.valueAsNumber)
  tempo.onchange = () => audio.configureMetronome(enabled,bpm)
  for (const step of [slower, faster]) step.onclick = () => {
    change(bpm + (step === faster ? 1 : -1))
    audio.configureMetronome(enabled,bpm)
  }
  toggle.onclick = () => {
    enabled = !enabled
    audio.unlock()
    audio.configureMetronome(enabled,bpm)
    audio.onBeat(0)
    refresh()
  }
  refresh()
}

                                                                                                                                     
                                                           
                        
                                                                     
                         

export async function saveTakeFile(bytes             , filename        )                   {
  const type = 'application/octet-stream'
  const file = new Blob([bytes], { type })
  const browser = window              
  if (browser.showSaveFilePicker) {
    let handle                        
    try {
      // Use the click's transient activation before any asynchronous work.
      handle = await browser.showSaveFilePicker({
        suggestedName:filename,
        types:[{description:'HtPiano recording',accept:{[type]:['.htkeys']}}],
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false
      if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error
    }
    if (handle) {
      const writer = await handle.createWritable()
      try {
        await writer.write(file)
        await writer.close()
      } catch (error) {
        await writer.abort().catch(() => {})
        throw error
      }
      return true
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href),30000)
  return true
}
