// One shared sound engine for the whole app.
// Browsers keep audio locked until the user touches the page, so the engine is
// created on the first touch or key press and re-armed on every later one
// (phones suspend audio when the app goes to the background).

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext }

let ctx: AudioContext | null = null
let master: GainNode | null = null
let armed = false
const listeners = new Set<(ready: boolean) => void>()

export function isSoundReady(): boolean {
  return ctx?.state === "running"
}

function notify() {
  const ready = isSoundReady()
  listeners.forEach((l) => l(ready))
}

function getCtx(): AudioContext | null {
  if (ctx) return ctx
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext
  if (!Ctor) return null
  ctx = new Ctor()
  ctx.onstatechange = notify
  return ctx
}

// Everything goes through a limiter so the chime can be loud without distorting
function getOutput(c: AudioContext): GainNode {
  if (master) return master
  const limiter = c.createDynamicsCompressor()
  limiter.threshold.value = -12
  limiter.knee.value = 6
  limiter.ratio.value = 12
  limiter.attack.value = 0.003
  limiter.release.value = 0.25
  master = c.createGain()
  master.gain.value = 1
  master.connect(limiter)
  limiter.connect(c.destination)
  return master
}

export function subscribeSound(cb: (ready: boolean) => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export async function unlockSound(): Promise<boolean> {
  const c = getCtx()
  if (!c) return false
  try {
    if (c.state !== "running") await c.resume()
    // a silent tick fully unlocks audio on iPhones and iPads
    const src = c.createBufferSource()
    src.buffer = c.createBuffer(1, 1, 22050)
    src.connect(c.destination)
    src.start(0)
  } catch {
    return false
  }
  notify()
  return c.state === "running"
}

function tone(
  c: AudioContext,
  freq: number,
  start: number,
  length: number,
  volume = 0.9
) {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = "triangle"
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain)
  gain.connect(getOutput(c))
  osc.start(start)
  osc.stop(start + length + 0.05)
}

// The three-note bell used for alerts (new order, order ready, and so on)
export function playChime(): void {
  const c = getCtx()
  if (!c) return
  void c.resume().catch(() => {})
  const t = c.currentTime + 0.03
  tone(c, 988, t, 0.28)
  tone(c, 1319, t + 0.22, 0.28)
  tone(c, 1760, t + 0.44, 0.6)
}

// Call once at app start: re-arms sound on every touch/key press and when
// the app comes back to the foreground.
export function initSound(): void {
  if (armed) return
  armed = true
  const arm = () => {
    if (!isSoundReady()) void unlockSound()
  }
  window.addEventListener("pointerdown", arm, { passive: true })
  window.addEventListener("keydown", arm)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && ctx && ctx.state !== "running") {
      void ctx.resume().catch(() => {})
    }
  })
}


// A short tick for every PIN key (all keys use the same sound)
export function playKey(): void {
  const c = getCtx()
  if (!c) return
  if (c.state !== "running") void c.resume().catch(() => {})
  tone(c, 1500, c.currentTime + 0.005, 0.07, 0.5)
}