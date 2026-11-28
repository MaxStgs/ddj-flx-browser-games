let context;
let noise;
let cabinGain;
let reloadMotor;

export async function enableAudio() {
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Audio) return false;
  try {
    context ??= new Audio();
    if (context.state !== 'running') await context.resume();
    return context.state === 'running';
  } catch {
    return false;
  }
}

function envelope(node, time, duration, level) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(.001, time);
  gain.gain.exponentialRampToValueAtTime(level, time + .006);
  gain.gain.exponentialRampToValueAtTime(.001, time + duration);
  node.connect(gain).connect(context.destination);
}

function tone(time, duration, from, to, level, type) {
  const oscillator = context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, time);
  oscillator.frequency.exponentialRampToValueAtTime(to, time + duration);
  envelope(oscillator, time, duration, level);
  oscillator.start(time);
  oscillator.stop(time + duration);
}

function texture(time, duration, frequency, level) {
  if (!noise) {
    noise = context.createBuffer(1, Math.ceil(context.sampleRate * .4), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  source.buffer = noise;
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = .75;
  source.connect(filter);
  envelope(filter, time, duration, level);
  source.start(time, 0, duration);
}

export function playCannonAudio() {
  if (context?.state !== 'running') return;
  const now = context.currentTime;
  tone(now, .29, 108, 36, .43, 'triangle');
  texture(now, .28, 760, .6);
  texture(now + .04, .32, 260, .30);
}

export function setReloadMotor(active) {
  if (!context || Boolean(reloadMotor) === active) return;
  const now = context.currentTime;
  if (active) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(118, now);
    oscillator.frequency.setTargetAtTime(195, now, .22);
    gain.gain.setValueAtTime(.002, now);
    gain.gain.setTargetAtTime(.075, now, .05);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    reloadMotor = { oscillator, gain };
    return;
  }
  const { oscillator, gain } = reloadMotor;
  reloadMotor = undefined;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setTargetAtTime(.001, now, .018);
  oscillator.stop(now + .09);
}

export function playCombatCue(cue) {
  if (cue === 'gun-reload-start') setReloadMotor(true);
  if (cue === 'gun-reload-end') setReloadMotor(false);
  if (context?.state !== 'running') return;
  const now = context.currentTime;
  switch (cue) {
    case 'radar-on':
      tone(now, .20, 210, 420, .12, 'triangle');
      tone(now + .15, .17, 440, 660, .12, 'sine');
      break;
    case 'radar-lock':
      tone(now, .09, 830, 830, .13, 'sine');
      tone(now + .12, .13, 1120, 1120, .14, 'sine');
      break;
    case 'missile-launch':
      texture(now, .34, 1250, .34);
      tone(now, .38, 180, 680, .19, 'triangle');
      break;
    case 'hull-hit':
      texture(now, .23, 365, .42);
      tone(now, .34, 73, 33, .30, 'triangle');
      texture(now + .045, .14, 1140, .20);
      break;
    case 'belt-shot':
      texture(now, .075, 1350, .29);
      tone(now, .08, 185, 66, .19, 'triangle');
      break;
    case 'belt-reload-start':
      texture(now, .11, 1900, .19);
      texture(now + .12, .29, 960, .15);
      tone(now + .28, .13, 230, 115, .11, 'triangle');
      break;
    case 'belt-reload-end':
      texture(now, .085, 2050, .21);
      tone(now, .09, 340, 155, .13, 'triangle');
      break;
    case 'feed-fuse-out':
      texture(now, .19, 2800, .24);
      tone(now + .02, .24, 285, 88, .115, 'square');
      break;
    case 'feed-repaired':
      texture(now, .05, 2300, .15);
      tone(now + .06, .09, 440, 520, .12, 'triangle');
      tone(now + .16, .12, 610, 710, .1, 'triangle');
      break;
    case 'gun-reload-start':
      texture(now, .12, 1600, .22);
      tone(now, .11, 290, 130, .13, 'triangle');
      break;
    case 'gun-reload-end':
      texture(now, .12, 2300, .25);
      tone(now, .13, 480, 175, .15, 'triangle');
      break;
    case 'gun-fuse-out':
      texture(now, .23, 740, .38);
      tone(now, .34, 210, 47, .20, 'triangle');
      break;
    case 'gun-repaired':
      texture(now, .055, 2000, .15);
      tone(now + .08, .18, 180, 490, .13, 'triangle');
      break;
    case 'gun-cooling':
      for (let i = 0; i < 4; i++) texture(now + i * .36, .38, 1250 - i * 160, .18 - i * .025);
      break;
    case 'radar-fuse-out':
      texture(now, .15, 2300, .29);
      tone(now + .03, .30, 470, 70, .17, 'triangle');
      break;
    case 'radar-repaired':
      texture(now, .045, 1700, .12);
      tone(now + .06, .11, 310, 430, .13, 'triangle');
      tone(now + .18, .19, 520, 740, .12, 'sine');
      break;
    case 'drone-destroyed':
      texture(now, .28, 530, .42);
      tone(now, .26, 155, 48, .21, 'triangle');
      break;
  }
}

export function setCabinAmbience(active) {
  if (!context || (!active && !cabinGain)) return;
  if (!cabinGain) {
    const duration = 8;
    const loop = context.createBuffer(1, Math.round(context.sampleRate * duration), context.sampleRate);
    const samples = loop.getChannelData(0);
    const cycle = 2 * Math.PI;
    let fan = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / context.sampleRate;
      const beat = time % .5;
      const beatFade = Math.min(1, beat * 180) * Math.exp(-beat * 14);
      const hum = Math.sin(time * cycle * 55) * .23 + Math.sin(time * cycle * 110) * .06;
      const pulse = Math.sin(time * cycle * (time % 2 < 1 ? 110 : 137.5)) * beatFade * .24;
      fan = .965 * fan + .035 * (Math.random() * 2 - 1);
      const air = fan * (.60 + .10 * Math.sin(time * cycle * .25));
      samples[i] = (hum + pulse + air) * Math.min(1, i / 128, (samples.length - 1 - i) / 128);
    }
    const source = context.createBufferSource();
    source.buffer = loop;
    source.loop = true;
    cabinGain = context.createGain();
    cabinGain.gain.value = 0;
    source.connect(cabinGain).connect(context.destination);
    source.start();
  }
  const now = context.currentTime;
  cabinGain.gain.cancelScheduledValues(now);
  cabinGain.gain.setTargetAtTime(active ? .11 : 0, now, active ? .28 : .10);
}
