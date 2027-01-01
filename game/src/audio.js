// Synthesised WebAudio sounds: stone rumble, clack, sweep brush, score chime.
let ctx = null, muted = false, rumble = null;
export function setMuted(m) { muted = m; if (m) stopRumble(); }
export function isMuted() { return muted; }
function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null) {
  if (muted) return; const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
  g.gain.setValueAtTime(gain, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
}
function noise(dur, filterFreq, gain = 0.1, type = 'lowpass') {
  if (muted) return; const c = ac(); if (!c) return;
  const len = Math.max(1, c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination); src.start();
}
export const sfx = {
  throwStone() { noise(0.5, 500, 0.08); },
  clack(strength = 1) { tone(1400 + strength * 600, 0.07, 'triangle', 0.1 + strength * 0.08, 700); noise(0.05, 3000, 0.06, 'highpass'); },
  sweep() { noise(0.16, 2400, 0.045, 'bandpass'); },
  score() { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.28, 'sine', 0.1), i * 110)); },
  lose() { [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sine', 0.09), i * 130)); },
  click() { tone(880, 0.06, 'sine', 0.06); },
  startRumble() {
    if (muted || rumble) return; const c = ac(); if (!c) return;
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3; }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g = c.createGain(); g.gain.value = 0.05;
    src.connect(f).connect(g).connect(c.destination); src.start();
    rumble = { src, g };
  },
  stopRumble() { stopRumble(); },
};
function stopRumble() {
  if (!rumble || !ctx) { rumble = null; return; }
  try { rumble.g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.15); rumble.src.stop(ctx.currentTime + 0.2); } catch {}
  rumble = null;
}
