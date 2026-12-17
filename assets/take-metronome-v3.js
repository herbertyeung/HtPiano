                                            

export const rate = 48000
export const eventLimit = 200000
export const maxEvents = eventLimit + 2 * (511 + 128)
const metronomeBytes = 7
export const maxBytes = 51 + metronomeBytes + maxEvents * 13

export const Op = {
  on: 1, off: 2, allOff: 3, cut: 4, instrument: 5, octave: 6, down: 7, up: 8, tuning: 9,
}         
                                                                                               
                                                                                                  
                                                                                                                                       

function check(ok         ) {
  if (!ok) throw Error('录制文件损坏或版本不受支持')
}

const limits = [[0,0], [0,127], [0,127], [0,0], [0,0], [0,15], [2,7], [1,511], [1,511], [-12,12]]

function validate(take      ) {
  const { duration, octave, tuning, keys, events } = take
  check(Number.isSafeInteger(duration) && duration > 0 && Number.isInteger(octave) && octave >= 2 && octave <= 7)
  check(Number.isInteger(tuning) && Math.abs(tuning) <= 12 && (keys.length === 0 || keys.length === 13))
  if (take.metronome) {
    const { enabled,bpm,beats,firstBeat } = take.metronome
    check(typeof enabled === 'boolean' && Number.isInteger(bpm) && bpm >= 40 && bpm <= 240 &&
      Number.isInteger(beats) && beats >= 1 && beats <= 12 &&
      Number.isInteger(firstBeat) && firstBeat >= 0 && firstBeat <= 0xffffffff && firstBeat < duration)
  }
  check(new Set(keys).size === keys.length && keys.every(k => Number.isInteger(k) &&
    ((k >= 2 && k <= 13) || (k >= 16 && k <= 27) || (k >= 30 && k <= 41) ||
      (k >= 43 && k <= 53) || k === 86)))
  check(events.length >= 3 && events.length <= maxEvents)
  let previous = 0
  for (const [i, event] of events.entries()) {
    const { frame, op, hand, value, velocity } = event
    check(Number.isSafeInteger(frame) && frame >= previous && frame <= duration && (hand === 0 || hand === 1))
    check(i >= 2 || (frame === 0 && op === Op.instrument && hand === i))
    check(Number.isInteger(op) && op > 0 && op < limits.length && Number.isInteger(value) &&
      value >= limits[op][0] && value <= limits[op][1])
    check(Number.isInteger(velocity) && (op === Op.on ? velocity > 0 && velocity <= 127 : velocity === 0))
    previous = frame
  }
}

// HTKY uses little-endian, signed 64-bit logical frames, even on 44.1 kHz devices.
export function decode(buffer             )       {
  check(buffer.byteLength >= 25 && buffer.byteLength <= maxBytes)
  const view = new DataView(buffer)
  const version = view.getUint16(4, true)
  check(view.getUint32(0, true) === 0x594b5448 && (version === 1 || version === 2 || version === 3) &&
    view.getInt32(6, true) === rate)
  const keyCount = view.getUint8(20)
  const keyStart = version === 3 ? 21 + metronomeBytes : 21
  const eventBytes = version === 1 ? 12 : 13
  let pos = keyStart + keyCount * 2
  check(pos + 4 <= buffer.byteLength)
  const count = view.getInt32(pos, true)
  pos += 4
  check(count >= 3 && count <= maxEvents && buffer.byteLength === pos + count * eventBytes)
  const take       = {
    duration: Number(view.getBigInt64(10, true)), octave: view.getUint8(18), tuning: view.getInt8(19),
    keys: Array.from({ length: keyCount }, (_, i) => view.getUint16(keyStart + 2 * i, true)), events: [],
  }
  if (version === 3) {
    const enabled = view.getUint8(21)
    check(enabled === 0 || enabled === 1)
    take.metronome = { enabled:enabled === 1, bpm:view.getUint8(22), beats:view.getUint8(23), firstBeat:view.getUint32(24,true) }
  }
  for (let i = 0; i < count; i++, pos += eventBytes) {
    const op = view.getUint8(pos + 8)
    take.events.push({
      frame: Number(view.getBigInt64(pos, true)), op, hand: view.getUint8(pos + 9)        ,
      value: view.getInt16(pos + 10, true),
      velocity: version !== 1 ? view.getUint8(pos + 12) : op === Op.on ? 127 : 0,
    })
  }
  validate(take)
  return take
}

export function encode(take      ) {
  validate(take)
  const metronome = take.metronome
  const buffer = new ArrayBuffer(25 + (metronome ? metronomeBytes : 0) + take.keys.length * 2 + take.events.length * 13)
  const view = new DataView(buffer)
  view.setUint32(0, 0x594b5448, true)
  view.setUint16(4, metronome ? 3 : 2, true)
  view.setInt32(6, rate, true)
  view.setBigInt64(10, BigInt(take.duration), true)
  view.setUint8(18, take.octave)
  view.setInt8(19, take.tuning)
  view.setUint8(20, take.keys.length)
  let pos = 21
  if (metronome) {
    view.setUint8(pos, Number(metronome.enabled))
    view.setUint8(pos + 1, metronome.bpm)
    view.setUint8(pos + 2, metronome.beats)
    view.setUint32(pos + 3, metronome.firstBeat, true)
    pos += metronomeBytes
  }
  for (const key of take.keys) {
    view.setUint16(pos, key, true)
    pos += 2
  }
  view.setInt32(pos, take.events.length, true)
  pos += 4
  for (const e of take.events) {
    view.setBigInt64(pos, BigInt(e.frame), true)
    view.setUint8(pos + 8, e.op)
    view.setUint8(pos + 9, e.hand)
    view.setInt16(pos + 10, e.value, true)
    view.setUint8(pos + 12, e.velocity)
    pos += 13
  }
  return buffer
}
