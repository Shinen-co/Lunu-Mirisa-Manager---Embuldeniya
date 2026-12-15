// Loud bells for the kitchen, the waiters and the cashier.
//
// The sound is made in code (no audio files to download) and pushed through a limiter, so it is
// as loud as the device can play. A web page can never go above the device's own volume, so the
// kitchen tablet and the cashier screen need their volume turned all the way up.
//
// Browsers only allow sound after the person has tapped the screen once on that page. This file
// listens for the first tap anywhere and unlocks itself.

export type BellKind = "kitchen" | "waiter" | "cashier"

// Real bells ring several tones at once. These are the ratios of those tones to the main note.
const PARTIALS: { ratio: number; gain: number; ring: number }[] = [
  { ratio: 0.5, gain: 1.0, ring: 1.0 },
  { ratio: 1.0, gain: 1.0, ring: 0.9 },
  { ratio: 1.183, gain: 0.8, ring: 0.75 },
  { ratio: 1.506, gain: 0.6, ring: 0.6 },
  { ratio: 2.0, gain: 0.75, ring: 0.55 },
  { ratio: 2.514, gain: 0.4, ring: 0.4 },
  { ratio: 3.011, gain: 0.3, ring: 0.3 },
  { ratio: 4.166, gain: 0.2, ring: 0.2 },
]

const SOUNDS: Record<BellKind, { f0: number; strikes: number; gap: number; ring: number }> = {
  // a big bell, struck three times
  kitchen: { f0: 262, strikes: 3, gap: 0.34, ring: 2.4 },
  // a bright "ding-ding" for the waiter
  waiter: { f0: 880, strikes: 2, gap: 0.2, ring: 1.3 },
  // a service-desk bell for the cashier
  cashier: { f0: 698, strikes: 2, gap: 0.14, ring: 1.1 },
}

// One strike of a bell, scheduled on any audio context (live or offline for testing)
export function buildBell(
  ctx: BaseAudioContext,
  out: AudioNode,
  kind: BellKind,
  when: number
): number {
  const s = SOUNDS[kind]
  for (let n = 0; n < s.strikes; n++) {
    const t = when + n * s.gap
    for (const p of PARTIALS) {
      const osc = ctx.createOscillator()
      const env = ctx.createGain()
      osc.type = "sine"
      osc.frequency.setValueAtTime(s.f0 * p.ratio, t)
      env.gain.setValueAtTime(0.0001, t)
      env.gain.linearRampToValueAtTime(0.22 * p.gain, t + 0.003)
      env.gain.exponentialRampToValueAtTime(0.0001, t + s.ring * p.ring)
      osc.connect(env).connect(out)
      osc.start(t)
      osc.stop(t + s.ring * p.ring + 0.05)
    }
    // the "clank" of the hammer hitting the metal
    const len = Math.floor(ctx.sampleRate * 0.03)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const src = ctx.createBufferSource()
    const hp = ctx.createBiquadFilter()
    const g = ctx.createGain()
    src.buffer = buf
    hp.type = "highpass"
    hp.frequency.value = 2500
    g.gain.value = 0.35
    src.connect(hp).connect(g).connect(out)
    src.start(t)
  }
  return when + (s.strikes - 1) * s.gap + s.ring
}

// Makes the sound as loud as possible without cracking: push hard, round off the peaks,
// then limit them and raise the level until the loudest moment just touches full scale.
export function loudChain(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const drive = ctx.createGain()
  drive.gain.value = 5
  const shaper = ctx.createWaveShaper()
  const curve = new Float32Array(2048)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.tanh(x * 1.6)
  }
  shaper.curve = curve
  shaper.oversample = "2x"
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 6
  comp.ratio.value = 20
  comp.attack.value = 0.001
  comp.release.value = 0.15
  const level = ctx.createGain()
  level.gain.value = 1.5
  drive.connect(shaper).connect(comp).connect(level)
  return { input: drive, output: level }
}

// ---------- live use ----------

let ctx: AudioContext | null = null
let chain: { input: AudioNode; output: AudioNode } | null = null
const listeners = new Set<(ready: boolean) => void>()
const alarms = new Map<string, number>()

function make(): AudioContext | null {
  if (ctx) return ctx
  const AC =
    typeof window !== "undefined"
      ? (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined
  if (!AC) return null
  ctx = new AC()
  chain = loudChain(ctx)
  chain.output.connect(ctx.destination)
  ctx.addEventListener("statechange", () => listeners.forEach((f) => f(isBellReady())))
  return ctx
}

export function isBellReady(): boolean {
  return ctx?.state === "running"
}

// Lets a screen show "tap to turn the bell on" while the browser is still blocking sound
export function subscribeBell(fn: (ready: boolean) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Call this from a tap. Also called automatically on the first tap anywhere on the page.
export async function unlockBell(): Promise<boolean> {
  const c = make()
  if (!c) return false
  if (c.state !== "running") {
    try {
      await c.resume()
    } catch {
      /* the browser said no; the next tap tries again */
    }
  }
  listeners.forEach((f) => f(isBellReady()))
  return isBellReady()
}

export function ringBell(kind: BellKind): void {
  const c = make()
  if (!c || !chain || c.state !== "running") return
  buildBell(c, chain.input, kind, c.currentTime + 0.02)
}

// Rings now, then again every few seconds, until stopAlarm is called with the same key
export function startAlarm(key: string, kind: BellKind, everyMs = 7000): void {
  if (alarms.has(key)) return
  ringBell(kind)
  alarms.set(key, window.setInterval(() => ringBell(kind), everyMs))
}

export function stopAlarm(key: string): void {
  const id = alarms.get(key)
  if (id === undefined) return
  window.clearInterval(id)
  alarms.delete(key)
}

export function stopAllAlarms(): void {
  for (const key of [...alarms.keys()]) stopAlarm(key)
}

if (typeof window !== "undefined") {
  const first = () => {
    void unlockBell()
  }
  window.addEventListener("pointerdown", first, { passive: true })
  window.addEventListener("keydown", first)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) first()
  })
}
