export function fuelMeterMessages(fuel) {
  const level = fuel <= 0 ? 0 : 38 + Math.round(Math.min(fuel, 100) / 100 * 89);
  return [[0xb0, 0x02, level], [0xb1, 0x02, level]];
}

export function createFlightAudio() {
  let context;
  let master;
  let noise;
  let enabled = false;
  let lastBeacon = -Infinity;
  let lastJet = -Infinity;
  let variant = 0;

  function tone(frequency, gain, duration, type = 'sine') {
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    const now = context.currentTime;
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.connect(volume).connect(master);
    volume.gain.value = gain;
    oscillator.start(now);
    if (duration) {
      volume.gain.setValueAtTime(.001, now);
      volume.gain.exponentialRampToValueAtTime(gain, now + .015);
      volume.gain.exponentialRampToValueAtTime(.001, now + duration);
      oscillator.stop(now + duration);
    }
    return volume;
  }

  return {
    async toggle() {
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
        noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        tone(55, .032);
        const shimmer = tone(82.4, .013);
        tone(110.25, .008);
        const drift = context.createOscillator();
        const depth = context.createGain();
        drift.frequency.value = .19;
        depth.gain.value = .008;
        drift.connect(depth).connect(shimmer.gain);
        drift.start();
      }
      await context.resume();
      enabled = !enabled;
      master.gain.setTargetAtTime(enabled ? .65 : 0, context.currentTime, .03);
      return enabled;
    },
    jet(turning) {
      if (!enabled) return;
      const now = context.currentTime;
      if (now - lastJet < .055) return;
      lastJet = now;
      const [frequency, length] = [[1500,.22],[2300,.27],[3100,.18]][variant++ % 3];
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const volume = context.createGain();
      source.buffer = noise;
      filter.type = 'bandpass';
      filter.frequency.value = turning ? frequency : frequency * .65;
      filter.Q.value = .65;
      source.connect(filter).connect(volume).connect(master);
      volume.gain.setValueAtTime(.001, now);
      volume.gain.exponentialRampToValueAtTime(.23, now + .014);
      volume.gain.exponentialRampToValueAtTime(.001, now + length);
      source.start(now, Math.random() * .6, length);
    },
    beacon(distance, approaching) {
      if (!enabled || !approaching || distance > 8) {
        lastBeacon = -Infinity;
        return;
      }
      const now = context.currentTime;
      const closeness = 1 - Math.max(0, distance) / 8;
      const interval = 1.05 - closeness * .87;
      if (now - lastBeacon < interval) return;
      tone(600 + closeness * 540, .042 + closeness * .045, .09, 'triangle');
      lastBeacon = now;
    },
  };
}
