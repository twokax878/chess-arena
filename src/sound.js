// Синтезированные звуки (Web Audio), без внешних файлов.
let ctx = null;
let enabled = localStorage.getItem('sound') !== 'off';

export function setSound(on) { enabled = on; localStorage.setItem('sound', on ? 'on' : 'off'); }
export function soundOn() { return enabled; }

function tone({ freq = 300, dur = 0.08, type = 'sine', gain = 0.25, noise = false, delay = 0 }) {
  if (!enabled) return;
  ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
  const t = ctx.currentTime + delay;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(ctx.destination);
  if (noise) {
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    src.buffer = buf; src.connect(f); f.connect(g); src.start(t);
  } else {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur);
  }
}

export const sfx = {
  move: () => tone({ freq: 900, dur: 0.07, noise: true, gain: 0.9 }),
  capture: () => { tone({ freq: 1400, dur: 0.09, noise: true, gain: 1 }); tone({ freq: 220, dur: 0.08, type: 'triangle', gain: 0.18 }); },
  check: () => { tone({ freq: 880, dur: 0.12, type: 'triangle', gain: 0.18 }); tone({ freq: 660, dur: 0.14, type: 'triangle', gain: 0.15, delay: 0.09 }); },
  end: () => [523, 659, 784].forEach((f, i) => tone({ freq: f, dur: 0.25, type: 'triangle', gain: 0.14, delay: i * 0.12 })),
  dice: () => [0, 0.07, 0.15, 0.26].forEach((d) => tone({ freq: 1800 + Math.random() * 900, dur: 0.05, noise: true, gain: 0.7, delay: d })),
  lose: () => [392, 330, 262].forEach((f, i) => tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.13, delay: i * 0.14 })),
};
