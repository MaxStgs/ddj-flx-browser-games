export const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));

export const weapons = {
  drone: { name: 'Дрон', color: '#c2ffd2', hp: 1, damage: 5, system: 'radar' },
  fighter: { name: 'Перехватчик', color: '#8dde9c', hp: 3, damage: 7, system: 'feed' },
  heavy: { name: 'Броненосец', color: '#e0ffc1', hp: 2, damage: 10, system: 'gun' },
};

export const defaultCounts = { drone: 3, fighter: 3, heavy: 3 };

function makeEncounters(counts) {
  const layouts = {
    drone: [[.25, .34], [.73, .30], [.37, .26]],
    fighter: [[.54, .55], [.45, .55], [.65, .55]],
    heavy: [[.62, .40], [.39, .62], [.53, .31]],
  };
  const encounters = [];
  for (let round = 0; round < Math.max(...Object.values(counts)); round++) {
    for (const type of Object.keys(layouts)) {
      if (round >= counts[type]) continue;
      const [x, y] = layouts[type][round % layouts[type].length];
      encounters.push([type, encounters.length * 3.5, x, y]);
    }
  }
  return encounters;
}

export function newCombat(counts = defaultCounts, { manualSystems = true, fuseDamage = true } = {}) {
  return {
    phase: 'ready', time: 0, next: 0, encounters: makeEncounters(counts), manualSystems, fuseDamage, enemies: [], shots: [], missiles: [],
    hull: 100, heat: 0, ammo: 18, shell: true, gunReload: 0, reload: 0, cool: 0,
    radar: false, lock: 0, target: null, markedBy: null, burst: 0, jammed: false,
    fuses: { radar: true, feed: true, gun: true }, repairs: {},
    x: .5, y: .5, sector: .5, lead: .5, hits: 0, message: 'Ожидание запуска',
  };
}

export function action(s, command) {
  if (s.phase !== 'active') return;
  const say = message => { s.message = message; };
  if (command.startsWith('repair:')) {
    const fuse = command.split(':')[1];
    if (fuse === 'feed') {
      if (!s.fuseDamage) return say('Подача ленты: выбивание предохранителей отключено');
      if (s.fuses.feed) return say('Подача ленты исправна');
      if (s.repairs.feed) return say('Подача ленты: ремонт уже идёт');
    }
    if (s.fuses[fuse] === false && !s.repairs[fuse]) {
      s.repairs[fuse] = .8;
      say('Установка предохранителя');
    }
  } else if (command === 'radar') {
    if (!s.fuses.radar) return say('Радар: верни предохранитель');
    s.radar = !s.radar;
    if (!s.radar) s.lock = 0;
    say(s.radar ? 'Радар включён' : 'Радар выключен');
    return s.radar ? 'radar-on' : undefined;
  } else if (command === 'missile') {
    if (s.lock < 1 || !s.target) return say('Ракета: дождись захвата дрона');
    s.missiles.push({ target: s.target, time: .7, x: .16, y: .96 });
    s.target = null;
    s.lock = 0;
    say('Ракета запущена');
    return 'missile-launch';
  } else if (command === 'cool') {
    if (!s.manualSystems) return say('Охлаждение: включи «Системы борта» в меню вылета');
    if (s.cool) return say('Охлаждение уже идёт');
    if (s.heat <= 0) return say('Охлаждение: реактор уже холодный');
    s.cool = 1.6;
    say('Охлаждение реактора');
    return 'gun-cooling';
  } else if (command === 'reload') {
    if (s.fuses.feed && !s.reload && s.ammo < 18) {
      s.reload = 1.4;
      say('Перезарядка пулемёта');
      return 'belt-reload-start';
    }
  } else if (command === 'gun-reload') {
    if (!s.fuses.gun) return say('Главное орудие: верни предохранитель');
    if (s.gunReload || s.shell) return;
    s.gunReload = s.manualSystems ? 1.4 : .65;
    say('Главное орудие: перезарядка');
    return 'gun-reload-start';
  } else if (command === 'cannon') {
    if (!s.fuses.gun) return say('Главное орудие: верни предохранитель');
    if (s.gunReload) return;
    if (!s.shell) return say('Главное орудие: нажми CUE для зарядки');
    if (s.jammed) return say('Реактор перегрет: включи охлаждение');
    s.shell = false;
    if (s.manualSystems) s.heat = clamp(s.heat + 54, 0, 100);
    s.shots.push({ x: s.x, y: s.y, color: '#e0ffc1', time: .24 });
    const target = s.enemies.find(e => e.type === 'heavy' && Math.hypot(e.x - s.x, e.y - s.y) < .065);
    if (!target) return say('Главное орудие: промах');
    if (!attackWindow(target)) return say('Рикошет · дождись зарядки залпа');
    target.hp--;
    target.attack = target.age + 6;
    say(target.hp ? 'Залп броненосца сорван' : 'Пробитие брони');
  }
}

export function beltY(s) {
  return .39 + .32 * s.lead;
}

export function attackWindow(enemy) {
  const untilAttack = enemy.attack - enemy.age;
  return untilAttack <= (enemy.type === 'fighter' ? 4 : 3.2);
}

export function tick(s, dt, firing, onCue, random = Math.random) {
  if (s.phase !== 'active') return;
  s.time += dt;
  const { encounters } = s;
  while (s.next < encounters.length && encounters[s.next][1] <= s.time) {
    const [type, , x, y] = encounters[s.next++];
    s.enemies.push({ type, x, y, baseX: x, baseY: y, age: 0, attack: type === 'heavy' ? 9 : 11, hp: weapons[type].hp, fromLeft: x < .5 });
  }
  for (const [key, time] of Object.entries(s.repairs)) {
    s.repairs[key] = time - dt;
    if (s.repairs[key] <= 0) {
      delete s.repairs[key];
      s.fuses[key] = true;
      onCue?.(key + '-repaired');
      s.message = 'Предохранитель на месте';
    }
  }
  if (s.reload) {
    s.reload = Math.max(0, s.reload - dt);
    if (!s.reload) {
      s.ammo = 18;
      onCue?.('belt-reload-end');
    }
  }
  if (s.gunReload) {
    s.gunReload = Math.max(0, s.gunReload - dt);
    if (!s.gunReload) {
      s.shell = true;
      s.message = 'Главное орудие заряжено';
      onCue?.('gun-reload-end');
    }
  }
  s.heat = clamp(s.heat - (s.cool ? 31 : 1) * dt, 0, 100);
  s.cool = Math.max(0, s.cool - dt);
  if (s.heat >= 92) s.jammed = true;
  if (s.heat <= 55) s.jammed = false;
  s.shots = s.shots.filter(shot => (shot.time -= dt) > 0);
  for (const enemy of s.enemies) {
    enemy.age += dt;
    if (enemy.type === 'fighter') {
      const run = clamp(1 - (enemy.attack - enemy.age) / 4);
      enemy.x = .12 + .76 * (enemy.fromLeft ? run : 1 - run);
      enemy.y = enemy.baseY + .08 * Math.sin(Math.PI * run);
    } else {
      const heavy = enemy.type === 'heavy';
      enemy.x = enemy.baseX + Math.sin(enemy.age * .8) * (heavy ? .04 : .12);
      enemy.y = enemy.baseY + Math.sin(enemy.age * 1.1) * (heavy ? .025 : .06);
    }
  }
  const target = s.radar && s.fuses.radar
    ? s.enemies.find(e => e.type === 'drone' && e.hp > 0 && !s.missiles.some(m => m.target === e)) : null;
  if (target !== s.target) s.lock = 0;
  s.target = target;
  if (target && s.lock < 1) {
    s.lock = clamp(s.lock + dt / .85);
    if (s.lock === 1) onCue?.('radar-lock');
  }
  s.missiles = s.missiles.filter(m => {
    const fraction = clamp(dt / m.time);
    m.x += (m.target.x - m.x) * fraction;
    m.y += (m.target.y - m.y) * fraction;
    m.time -= dt;
    if (m.time > 0) return true;
    m.target.hp = 0;
    onCue?.('drone-destroyed');
    return false;
  });
  s.burst = Math.max(0, s.burst - dt);
  if (firing && !s.burst && !s.reload && s.ammo && s.fuses.feed && !s.jammed) {
    s.burst = .15;
    s.ammo--;
    if (s.manualSystems) s.heat = clamp(s.heat + 6, 0, 100);
    onCue?.('belt-shot');
    s.shots.push({ x: s.sector, y: beltY(s), color: '#8dde9c', time: .13 });
    const target = s.enemies.find(e => e.type === 'fighter' && attackWindow(e) && Math.abs(e.x - s.sector) < .105 && Math.abs(e.y - beltY(s)) < .067);
    if (target) target.hp--;
  }
  s.enemies = s.enemies.filter(enemy => {
    if (enemy.hp > 0) return true;
    s.hits++;
    if (enemy === s.markedBy) s.markedBy = null;
    s.message = '{target} уничтожен'
    s.messageTarget = enemy.type;
    return false;
  });
  for (const enemy of s.enemies) {
    if (enemy.age < enemy.attack) continue;
    enemy.attack += enemy.type === 'fighter' ? 8 : 7;
    const { damage, system } = weapons[enemy.type];
    const boosted = enemy.type !== 'drone' && s.markedBy !== null;
    if (enemy.type === 'drone') s.markedBy = enemy;
    else if (boosted) s.markedBy = null;
    if (enemy.type === 'fighter') enemy.fromLeft = !enemy.fromLeft;
    s.hull = Math.max(0, s.hull - damage - (boosted ? 5 : 0));
    onCue?.('hull-hit');
    s.message = enemy.type === 'drone' ? 'Дрон навёл врагов · сбей его до следующего удара' :
      boosted ? 'Усиленный удар по метке дрона' : 'Попадание · повреждён корпус';
    if (s.fuseDamage && s.fuses[system] && (system !== 'radar' || random() < .1)) {
      s.fuses[system] = false;
      onCue?.(system + '-fuse-out');
      if (system === 'radar') { s.radar = false; s.lock = 0; }
      s.message = 'Попадание · выбит предохранитель';
    }
  }
  if (!s.hull) s.phase = 'lost';
  else if (s.next === encounters.length && !s.enemies.length) s.phase = 'won';
}

const rightPads = {
  0x00: 'repair:radar',
  0x01: 'repair:feed',
  0x05: 'cool',
  0x21: 'repair:feed',
  0x25: 'cool',
  0x26: 'cool',
};

export function combatMidi([status, address, value]) {
  if (value === undefined) return null;
  if (status === 0xb0 || status === 0xb1) {
    const right = status === 0xb1;
    if ([0x21, 0x22, 0x23].includes(address)) {
      return { axis: right ? 'belt-jog' : 'jog', value: value - 64 };
    }
    if (address === 0x13) return { axis: right ? 'lead' : 'y', value: 1 - value / 127 };
  }
  const note = keyboardMidi([status, address, value]);
  if (!note) return null;
  if ((note.channel === 4 || note.channel === 5) && address === 0x47) return { button: 'radar', down: note.down };
  if (note.channel === 7 && address === 0x00) return { button: 'repair:gun', down: note.down };
  if (note.channel === 9 && rightPads[address]) {
    return { button: rightPads[address], down: note.down };
  }
  if (note.channel <= 1 && address === 0x0b) return { button: note.channel ? 'missile' : 'cannon', down: note.down };
  if (note.channel <= 1 && address === 0x0c) return { button: note.channel ? 'reload' : 'gun-reload', down: note.down };
  if (note.channel === 1 && address === 0x36) return { button: 'burst', down: note.down };
  return null;
}

export function combatLights(state, blink, { cannon = false, missile = false } = {}) {
  const active = state.phase === 'active';
  // The first physical meter segment lights at MIDI value 0x26.
  const meter = active && state.heat > 0 ? Math.round(0x26 + (0x7f - 0x26) * clamp(state.heat / 100)) : 0;
  const lamp = on => active && on ? 0x7f : 0;
  return [
    [0xb0, 0x02, meter],
    [0xb1, 0x02, meter],
    [0x97, 0x00, lamp(!state.fuses.gun && blink)],
    [0x99, 0x00, lamp(!state.fuses.radar && blink)],
    [0x99, 0x01, lamp(!state.fuses.feed && blink)],
    [0x99, 0x21, lamp(!state.fuses.feed && blink)],
    [0x90, 0x0c, lamp(state.shell || blink)],
    [0x91, 0x0c, lamp(state.ammo > 0 || blink)],
    [0x96, 0x63, 0],
    [0x90, 0x1b, 0],
    [0x91, 0x1b, 0],
    // FX uses its own blink mode to indicate an active radar.
    [0x94, 0x47, lamp(state.radar && state.fuses.radar)],
    [0x90, 0x0b, cannon ? 0x7f : 0],
    [0x91, 0x0b, missile ? 0x7f : 0],
  ];
}

export const noteBindings = {
  '-6': 'gun-reload', '-5': 'cannon', '-4': 'gun-left', '-3': 'gun-right', '-2': 'gun-up', '-1': 'gun-down',
  0: 'radar', 1: 'missile', 2: 'sector-left', 3: 'sector-right', 4: 'lead-up',
  5: 'lead-down', 6: 'burst', 7: 'cool', 8: 'reload',
  9: 'repair:radar', 10: 'repair:feed', 11: 'repair:gun',
};

export function keyboardMidi([status, pitch, velocity]) {
  if (velocity === undefined) return null;
  const type = status & 0xf0;
  if (type !== 0x90 && type !== 0x80) return null;
  return { pitch, channel: status & 0x0f, down: type === 0x90 && velocity > 0 };
}
