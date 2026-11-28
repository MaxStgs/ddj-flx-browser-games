export const jets = [
  { id:'left', label:'Смещение влево', key:'KeyA', deck:1, pad:1, dx:-.12 },
  { id:'right', label:'Смещение вправо', key:'KeyD', deck:1, pad:2, dx:.12 },
  { id:'forward', label:'Сближение', key:'KeyW', deck:1, pad:3, dz:-.16 },
  { id:'back', label:'Отход / торможение', key:'KeyS', deck:1, pad:4, dz:.16 },
  { id:'ccw', label:'Поворот влево', key:'KeyQ', deck:2, pad:1, da:-1.5 },
  { id:'cw', label:'Поворот вправо', key:'KeyE', deck:2, pad:2, da:1.5 },
];

export const limits = { z:.45, x:.25, vx:.15, vz:.24, angle:5, spin:1.5 };
export const newFlight = (cargo = false) => ({
  z:14, x:1.6, vz:-.24, vx:.04, angle:12, spin:0,
  fuel:100, pulses:0, time:0, phase:'ready', reason:'',
  response:cargo ? .5 : 1,
  ...(cargo ? { x:1.2, vx:0, angle:6 } : {}),
});

export function randomStart(cargo, random = Math.random) {
  const z = 11 + random() * 5;
  const x = (.65 + random() * .95) * (random() < .5 ? -1 : 1);
  const angle = (6 + random() * (cargo ? 3 : 6)) * (random() < .5 ? -1 : 1);
  return { z, x, angle };
}

export function fire(s, jet) {
  if (!['ready','flight'].includes(s.phase) || s.fuel < 2) return false;
  s.phase = 'flight';
  s.vx += (jet.dx ?? 0) * s.response;
  s.vz += (jet.dz ?? 0) * s.response;
  s.spin += (jet.da ?? 0) * s.response;
  s.fuel -= 2;
  s.pulses++;
  return true;
}

export function checks(s) {
  return [
    { label:'Боковое смещение', ok:Math.abs(s.x) <= limits.x },
    { label:'Боковая скорость', ok:Math.abs(s.vx) <= limits.vx },
    { label:'Скорость сближения', ok:s.vz < 0 && -s.vz <= limits.vz + 1e-9 },
    { label:'Угол', ok:Math.abs(s.angle) <= limits.angle },
    { label:'Скорость поворота', ok:Math.abs(s.spin) <= limits.spin },
  ];
}

export function step(s, dt) {
  if (s.phase !== 'flight') return;
  const contact = s.vz < 0 && s.z + s.vz * dt <= limits.z;
  const elapsed = contact ? Math.max(0, (s.z - limits.z) / -s.vz) : dt;
  s.z += s.vz * elapsed;
  s.x += s.vx * elapsed;
  s.angle = ((s.angle + s.spin * elapsed + 180) % 360 + 360) % 360 - 180;
  s.time += elapsed;
  if (contact) {
    const failed = checks(s).filter(check => !check.ok);
    s.phase = failed.length ? 'failed' : 'docked';
    s.reason = failed.length ? failed.map(check => check.label).join(', ') : '';
  } else if (s.z > 35 || Math.abs(s.x) > 8) {
    s.phase = 'failed';
    s.reason = 'Выход из зоны сближения';
  } else if (s.fuel === 0 && s.vz >= 0) {
    s.phase = 'failed';
    s.reason = 'Топливо исчерпано, сближение остановлено';
  }
}

export function midiPad(data) {
  const [status, note, velocity] = data;
  if (data.length !== 3) return null;
  const kind = status & 0xf0;
  const channel = status & 0xf;
  if (kind !== 0x80 && kind !== 0x90) return null;
  const deck = [7,8].includes(channel) ? 1 : [9,10].includes(channel) ? 2 : 0;
  const jet = jets.find(item => item.deck === deck && item.pad === note + 1);
  const down = kind === 0x90 && velocity > 0;
  // A shifted release can arrive after an unshifted press.
  if (!jet || (down && [8,10].includes(channel))) return null;
  return { jet, down };
}

export function crossfaderSpeed(data) {
  const [status, address, value] = data;
  if (data.length !== 3 || status !== 0xb6 || address !== 0x1f) return null;
  // The center dead zone absorbs small variations around the physical midpoint.
  if (value >= 59 && value <= 68) return 0;
  return .36 * (value < 59 ? (value - 59) / 59 : (value - 68) / 59);
}

export function createFlightMidiDecoder() {
  const jogTravel = [0, 0];

  return data => {
    const [status, address, value] = data;
    if (data.length !== 3) return [];
    if ((status !== 0xb0 && status !== 0xb1) || ![0x21, 0x22, 0x23].includes(address)) return [];
    const deck = status - 0xb0;
    const travel = value - 64;
    if (!travel) return [];
    if (Math.sign(travel) !== Math.sign(jogTravel[deck])) jogTravel[deck] = 0;
    jogTravel[deck] += travel;
    const count = Math.trunc(jogTravel[deck] / 24);
    jogTravel[deck] -= count * 24;
    const jet = jets[deck === 0 ? (count < 0 ? 4 : 5) : (count < 0 ? 3 : 2)];
    return Array(Math.abs(count)).fill(jet);
  };
}
