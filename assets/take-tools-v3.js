const processor = "/assets/processor-take-metronome-v3.js"
                                            
                                                        
                                                            

export class Output {
           banks = [0, 0]
          context               
          gain           
          sampler                   
          volume = 0.8
          metronome                   = { enabled:false, bpm:120, beats:4, firstBeat:0 }
  playbackMetronome                   
          practicing = false
  onError = (_reason        , _detail         ) => {}
  onStatus = (_sampleRate        ) => {}
  onProgress = (_state          ) => {}
  onBeat = (_beat        ) => {}

  configureMetronome(enabled         , bpm        ) {
    this.metronome = { ...this.metronome, enabled, bpm }
    this.sendTempo()
  }

          sendTempo() {
    this.sampler?.port.postMessage({ type:'tempo', bpm:this.practicing || !this.metronome.enabled ? 0 : this.metronome.bpm })
  }

  recordingMetronome() {
    if (this.metronome.enabled) this.sendTempo()
    return this.metronome.enabled || this.metronome.bpm !== 120 ? { ...this.metronome } : undefined
  }

  setPractice(active         ) {
    this.practicing = active
    this.sendTempo()
    this.onBeat(0)
  }

  transport(message           ) {
    if (message.type === 'play' || message.type === 'stop') {
      this.playbackMetronome = message.type === 'play'
        ? message.metronome ?? { ...this.metronome, enabled:false }
        : undefined
      this.onBeat(0)
    }
    this.sampler?.port.postMessage(message, message.type === 'play' ? [message.events.buffer] : [])
  }

  configureSession() {
                                   
    const option = document.getElementById('sessionOption') 
    const playback = document.getElementById('sessionPlayback')                    
    try {
      const session = (navigator                                          ).audioSession
      if (!session || !('type' in session)) return
      option.hidden = false
      playback.checked = session.type === 'playback'
      playback.onchange = () => {
        try {
          session.type = playback.checked ? 'playback' : 'auto'
        } catch {
          option.hidden = true
        }
        playback.checked = session.type === 'playback'
        playback.blur()
      }
    } catch { /* AudioSession is optional. Standard Web Audio still works. */ }
  }

  async load() {
    try {
      if (!isSecureContext) throw Error('请通过 HTTPS 或 localhost 打开，以启用音频')
      if (typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') {
        throw Error('当前浏览器不支持网页音频')
      }
      const context = new AudioContext({ latencyHint: 0.005 })
      this.context = context
      this.gain = context.createGain()
      this.gain.gain.value = this.volume
      this.gain.connect(context.destination)
      async function loadBank(file        ) {
        const response = await fetch('/' + file)
        if (!response.ok) throw Error('音库加载失败', { cause: 'HTTP ' + response.status })
        return response.arrayBuffer()
      }
      const [bank, guitar] = await Promise.all([
        loadBank('instruments.htbank'), loadBank('nylon.htbank'),
        context.audioWorklet.addModule(processor),
      ])
      const sampler = new AudioWorkletNode(context, 'ht-sampler', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
      })
      sampler.onprocessorerror = () => this.onError('音频线程停止')
      sampler.port.onmessage = ({ data }) => {
        if (typeof data === 'object' && 'beat' in data) this.onBeat(data.beat)
        else if (typeof data === 'object') this.onProgress(data)
        else if (data !== 'ready') this.onError(data)
      }
      sampler.connect(this.gain)
      sampler.port.postMessage({ type: 'banks', bank, guitar }, [bank, guitar])
      this.sampler = sampler
      context.onstatechange = () => this.status()
      this.status()
    } catch (error) {
      const detail = error instanceof Error && typeof error.cause === 'string' ? error.cause : undefined
      this.onError(error instanceof Error ? error.message : String(error), detail)
      await this.context?.close()
      return false
    }
    return true
  }

          status() {
    if (!this.context) return
    this.onStatus(this.context.state === 'running' ? this.context.sampleRate : 0)
  }

  get time() { return this.context?.currentTime ?? 0 }

  setVolume(level        ) {
    this.volume = level
    this.gain?.gain.setTargetAtTime(level, this.time, 0.008)
  }

  unlock() {
    if (this.context && this.context.state !== 'running') {
      void this.context.resume().catch(error => this.onError(String(error)))
    }
  }

  // Separate mixer lanes keep demonstration releases independent of held student keys.
  example(midi         , hand = 0, bank = 0, velocity = 0) {
    if (midi === undefined) {
      for (const lane of [2,3]) this.sampler?.port.postMessage({ type:'cut',hand:lane,midi:0,velocity:0,bank:0 })
    } else this.sampler?.port.postMessage({ type:'on',hand:hand+2,midi,velocity,bank })
  }

  send       = (type, hand, midi, velocity) => {
    this.sampler?.port.postMessage({ type, hand, midi, velocity, bank: this.banks[hand] })
  }
}

                                            
import { eventLimit, Op, rate,                                  } from './take-metronome-v3.js'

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
