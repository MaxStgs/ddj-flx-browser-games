import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../dist/combat-i18n.mjs';
import { action, attackWindow, clamp, combatLights, combatMidi, keyboardMidi, newCombat, noteBindings, tick } from '../dist/combat.mjs';

test('Боевой вылет можно пройти с применением всех трёх орудий', () => {
  const s = newCombat();
  s.phase = 'active';
  action(s, 'radar');
  for (let frame = 0; frame < 1800 && s.phase === 'active'; frame++) {
    const fighter = s.enemies.find(e => e.type === 'fighter');
    const heavy = s.enemies.find(e => e.type === 'heavy');
    if (s.lock >= 1) action(s, 'missile');
    if (heavy && attackWindow(heavy) && s.shell) {
      s.x = heavy.x;
      s.y = heavy.y;
      action(s, 'cannon');
    }
    if (!s.shell) action(s, 'gun-reload');
    if (!s.ammo) action(s, 'reload');
    if (s.heat > 65) action(s, 'cool');
    if (fighter) {
      s.sector = fighter.x;
      s.lead = clamp((fighter.y - .39) / .32);
    }
    tick(s, .05, Boolean(fighter && attackWindow(fighter)));
  }
  assert.equal(s.phase, 'won');
  assert.equal(s.hits, 9);
  assert.equal(s.hull, 100);
});

test('Вражеский огонь отключает радар до установки предохранителя', () => {
  const s = newCombat();
  s.phase = 'active';
  action(s, 'radar');
  for (let frame = 0; frame < 225; frame++) tick(s, .05, false, undefined, () => 0);
  assert.equal(s.fuses.radar, false);
  assert.equal(s.hull, 95);
  action(s, 'radar');
  assert.equal(s.radar, false);
  action(s, 'repair:radar');
  for (let frame = 0; frame < 17; frame++) tick(s, .05, false);
  assert.equal(s.fuses.radar, true);
  action(s, 'radar');
  assert.equal(s.radar, true);
});

test('FLX4 разделяет вращение, касание, отпускание и оси', () => {
  assert.deepEqual(combatMidi([0xb0, 0x21, 63]), { axis: 'jog', value: -1 });
  assert.deepEqual(combatMidi([0xb0, 0x22, 65]), { axis: 'jog', value: 1 });
  assert.equal(combatMidi([0x90, 0x36, 127]), null);
  assert.deepEqual(combatMidi([0x90, 0x0b, 127]), { button: 'cannon', down: true });
  assert.deepEqual(combatMidi([0x90, 0x0c, 127]), { button: 'gun-reload', down: true });
  assert.equal(combatMidi([0x90, 0x54, 127]), null);
  assert.deepEqual(combatMidi([0x80, 0x0b, 127]), { button: 'cannon', down: false });
  assert.deepEqual(combatMidi([0x90, 0x0b, 0]), { button: 'cannon', down: false });
  assert.deepEqual(combatMidi([0x91, 0x0c, 127]), { button: 'reload', down: true });
  assert.deepEqual(combatMidi([0x91, 0x36, 127]), { button: 'burst', down: true });
  assert.deepEqual(combatMidi([0x81, 0x36, 127]), { button: 'burst', down: false });
  assert.deepEqual(combatMidi([0xb0, 0x13, 127]), { axis: 'y', value: 0 });
  assert.deepEqual(combatMidi([0xb1, 0x21, 65]), { axis: 'belt-jog', value: 1 });
  assert.deepEqual(combatMidi([0xb1, 0x13, 127]), { axis: 'lead', value: 0 });
  assert.deepEqual(combatMidi([0xb1, 0x13, 0]), { axis: 'lead', value: 1 });
  assert.equal(combatMidi([0x90, 0x67, 127]), null);
});

test('MIDI-клавиатура различает зоны и оба формата отпускания', () => {
  assert.deepEqual(keyboardMidi([0x92, 55, 90]), { channel: 2, pitch: 55, down: true });
  assert.deepEqual(keyboardMidi([0x92, 55, 0]), { channel: 2, pitch: 55, down: false });
  assert.deepEqual(keyboardMidi([0x82, 60, 45]), { channel: 2, pitch: 60, down: false });
  assert.equal(keyboardMidi([0xb0, 60, 127]), null);
  assert.equal(noteBindings[55 - 60], 'cannon');
  assert.equal(noteBindings[60 - 60], 'radar');
  assert.equal(noteBindings[66 - 60], 'burst');
  assert.equal(noteBindings[71 - 60], 'repair:gun');
});

test('Выбранные количества определяют состав миссии и условие победы', () => {
  const mixed = newCombat({ drone: 2, fighter: 0, heavy: 1 });
  assert.deepEqual(mixed.encounters.map(([type]) => type), ['drone', 'heavy', 'drone']);
  const s = newCombat({ drone: 1, fighter: 0, heavy: 0 });
  s.phase = 'active';
  action(s, 'radar');
  for (let i = 0; i < 20; i++) tick(s, .05, false);
  assert.equal(s.lock, 1);
  action(s, 'missile');
  for (let i = 0; i < 20; i++) tick(s, .05, false);
  assert.equal(s.hits, 1);
  assert.equal(s.phase, 'won');
});

test('Простой режим заряжает пушку отдельной кнопкой и сохраняет предохранители под огнём', () => {
  const s = newCombat({ drone: 1, fighter: 0, heavy: 1 }, { manualSystems: false, fuseDamage: false });
  s.phase = 'active';
  action(s, 'radar');
  action(s, 'cannon');
  assert.equal(s.shell, false);
  assert.equal(s.gunReload, 0);
  assert.equal(action(s, 'gun-reload'), 'gun-reload-start');
  for (let frame = 0; frame < 20; frame++) tick(s, .05, true);
  assert.equal(s.shell, true);
  assert.ok(s.ammo < 18);
  assert.equal(s.heat, 0);
  for (let frame = 0; frame < 210; frame++) tick(s, .05, true);
  assert.equal(s.hull, 95);
  assert.equal(s.fuses.radar, true);
  assert.equal(s.radar, true);
});

test('DDJ-FLX4: FX переключает радар, Play/Pause правой деки запускает ракету', () => {
  assert.deepEqual(combatMidi([0x94, 0x47, 127]), { button: 'radar', down: true });
  assert.deepEqual(combatMidi([0x95, 0x47, 127]), { button: 'radar', down: true });
  assert.deepEqual(combatMidi([0x94, 0x47, 0]), { button: 'radar', down: false });
  assert.deepEqual(combatMidi([0x91, 0x0b, 127]), { button: 'missile', down: true });
  assert.deepEqual(combatMidi([0x81, 0x0b, 0]), { button: 'missile', down: false });
  assert.equal(combatMidi([0x91, 0x54, 127]), null);
});

test('Четыре сигнала ракеты выдаются по одному разу в порядке событий', () => {
  const s = newCombat({ drone: 1, fighter: 0, heavy: 0 });
  s.phase = 'active';
  const cues = [action(s, 'radar')];
  assert.equal(action(s, 'missile'), undefined);
  const advance = frames => {
    for (let i = 0; i < frames; i++) tick(s, .05, false, cue => cues.push(cue));
  };
  advance(25);
  cues.push(action(s, 'missile'));
  assert.equal(action(s, 'missile'), undefined);
  advance(25);
  assert.deepEqual(cues, ['radar-on', 'radar-lock', 'missile-launch', 'drone-destroyed']);
  assert.equal(s.phase, 'won');
});

test('Правый HOT CUE пэд 1 ремонтирует радар со звуком после восстановления', () => {
  const pad = combatMidi([0x99, 0x00, 127]);
  assert.deepEqual(pad, { button: 'repair:radar', down: true });
  assert.deepEqual(combatMidi([0x89, 0x00, 0]), { button: 'repair:radar', down: false });
  assert.deepEqual(combatMidi([0x97, 0x00, 127]), { button: 'repair:gun', down: true });
  assert.deepEqual(combatMidi([0x99, 0x01, 127]), { button: 'repair:feed', down: true });
  const s = newCombat({ drone: 1, fighter: 0, heavy: 0 });
  s.phase = 'active';
  const cues = [];
  const advance = frames => {
    for (let i = 0; i < frames; i++) tick(s, .05, false, cue => cues.push(cue), () => 0);
  };
  advance(380);
  assert.deepEqual(cues, ['hull-hit', 'radar-fuse-out', 'hull-hit']);
  action(s, pad.button);
  advance(15);
  assert.equal(s.fuses.radar, false);
  advance(2);
  assert.equal(s.fuses.radar, true);
  assert.deepEqual(cues, ['hull-hit', 'radar-fuse-out', 'hull-hit', 'radar-repaired']);
});

test('Отказ радара происходит при броске ниже 10%, урон корпусу остаётся', () => {
  for (const [roll, intact] of [[.099, false], [.1, true], [.99, true]]) {
    const s = newCombat({ drone: 1, fighter: 0, heavy: 0 });
    s.phase = 'active';
    for (let i = 0; i < 225; i++) tick(s, .05, false, undefined, () => roll);
    assert.equal(s.hull, 95);
    assert.equal(s.fuses.radar, intact);
  }
});

test('Левый HOT CUE пэд 1 чинит пушку, правый BEAT JUMP пэд 7 охлаждает', () => {
  const repair = combatMidi([0x97, 0x00, 127]);
  const cool = combatMidi([0x99, 0x26, 127]);
  assert.deepEqual(repair, { button: 'repair:gun', down: true });
  assert.deepEqual(combatMidi([0x87, 0x00, 0]), { button: 'repair:gun', down: false });
  assert.equal(combatMidi([0x99, 0x22, 127]), null);
  assert.deepEqual(cool, { button: 'cool', down: true });
  assert.equal(combatMidi([0x97, 0x26, 127]), null);
  const s = newCombat({ drone: 0, fighter: 0, heavy: 1 });
  s.phase = 'active';
  const cues = [];
  const advance = frames => {
    for (let i = 0; i < frames; i++) tick(s, .05, false, cue => cues.push(cue));
  };
  advance(225);
  assert.deepEqual(cues, ['hull-hit', 'gun-fuse-out']);
  action(s, repair.button);
  advance(17);
  assert.deepEqual(cues, ['hull-hit', 'gun-fuse-out', 'gun-repaired']);
  action(s, 'cannon');
  assert.equal(action(s, cool.button), 'gun-cooling');
  const { heat } = s;
  assert.equal(action(s, 'gun-reload'), 'gun-reload-start');
  advance(27);
  assert.equal(s.shell, false);
  advance(2);
  assert.equal(cues.at(-1), 'gun-reload-end');
  assert.equal(s.shell, true);
  assert.ok(s.heat < heat);
});

test('Пулемёт звучит только при выстреле, смене ленты, поломке и ремонте', () => {
  const reload = combatMidi([0x91, 0x0c, 127]);
  const repair = combatMidi([0x99, 0x21, 127]);
  const cool = combatMidi([0x99, 0x25, 127]);
  assert.deepEqual(reload, { button: 'reload', down: true });
  assert.deepEqual(repair, { button: 'repair:feed', down: true });
  assert.deepEqual(cool, { button: 'cool', down: true });

  const s = newCombat({ drone: 0, fighter: 1, heavy: 0 });
  s.phase = 'active';
  s.sector = 0;
  const cues = [];
  const advance = (frames, firing = false) => {
    for (let i = 0; i < frames; i++) tick(s, .05, firing, cue => cues.push(cue));
  };
  assert.equal(action(s, reload.button), undefined);
  advance(1, true);
  assert.equal(s.ammo, 17);
  cues.push(action(s, reload.button));
  advance(24, true);
  assert.equal(s.ammo, 17);
  advance(5);
  assert.equal(s.ammo, 18);
  advance(220);
  assert.equal(s.fuses.feed, false);
  advance(4, true);
  assert.equal(s.ammo, 18);
  action(s, repair.button);
  advance(17);
  assert.equal(s.fuses.feed, true);
  assert.deepEqual(cues, ['belt-shot', 'belt-reload-start', 'belt-reload-end', 'hull-hit', 'feed-fuse-out', 'feed-repaired']);
});

test('Правые пэды 2 и 6 работают в HOT CUE и BEAT JUMP', () => {
  for (const modeOffset of [0x00, 0x20]) {
    for (const [index, button] of [[1, 'repair:feed'], [5, 'cool']]) {
      const pitch = modeOffset + index;
      assert.deepEqual(combatMidi([0x99, pitch, 127]), { button, down: true });
      assert.deepEqual(combatMidi([0x99, pitch, 0]), { button, down: false });
      assert.deepEqual(combatMidi([0x89, pitch, 0]), { button, down: false });
      assert.equal(combatMidi([0x97, pitch, 127]), null);
    }
  }
});

test('Пэды обслуживания объясняют, почему действие недоступно', () => {
  const s = newCombat(undefined, { manualSystems: false, fuseDamage: false });
  s.phase = 'active';
  assert.equal(action(s, 'cool'), undefined);
  assert.match(s.message, /Системы борта/);
  action(s, 'repair:feed');
  assert.match(s.message, /выбивание предохранителей отключено/);
  s.manualSystems = true;
  s.fuseDamage = true;
  action(s, 'cool');
  assert.match(s.message, /реактор уже холодный/);
  action(s, 'repair:feed');
  assert.match(s.message, /Подача ленты исправна/);
});

test('Обе шкалы показывают общий нагрев, пэды и CH CUE отражают состояние систем', () => {
  const s = newCombat();
  const lamps = blink => combatLights(s, blink).slice(0, 8).map(message => message[2]);
  assert.deepEqual(lamps(true), [0, 0, 0, 0, 0, 0, 0, 0]);
  s.phase = 'active';
  assert.deepEqual(lamps(false), [0, 0, 0, 0, 0, 0, 127, 127]);
  s.heat = 100;
  s.fuses = { radar: false, feed: false, gun: false };
  s.shell = false;
  s.ammo = 0;
  assert.deepEqual(lamps(true), [127, 127, 127, 127, 127, 127, 127, 127]);
  assert.deepEqual(lamps(false), [127, 127, 0, 0, 0, 0, 0, 0]);
  s.fuses.gun = true;
  s.ammo = 1;
  assert.deepEqual(lamps(false), [127, 127, 0, 0, 0, 0, 0, 127]);
});

test('Орудия нагревают вдвое быстрее, пассивное охлаждение снимает 1 пункт в секунду', () => {
  const s = newCombat();
  s.phase = 'active';
  action(s, 'cannon');
  assert.equal(s.heat, 54);
  tick(s, 1, true);
  assert.equal(s.heat, 59);
  tick(s, 1, false);
  assert.equal(s.heat, 58);
  action(s, 'cool');
  tick(s, 1, false);
  assert.equal(s.heat, 27);
});

test('Подсветка FX отражает радар, а PLAY/PAUSE — выстрелы каждой деки', () => {
  const s = newCombat();
  s.phase = 'active';
  const lights = flashes => combatLights(s, false, flashes).slice(8);
  assert.deepEqual(lights(), [
    [0x96, 0x63, 0], [0x90, 0x1b, 0], [0x91, 0x1b, 0],
    [0x94, 0x47, 0], [0x90, 0x0b, 0], [0x91, 0x0b, 0],
  ]);
  action(s, 'radar');
  assert.deepEqual(lights({ cannon: true }).slice(-3), [
    [0x94, 0x47, 127], [0x90, 0x0b, 127], [0x91, 0x0b, 0],
  ]);
  s.fuses.radar = false;
  assert.deepEqual(lights({ missile: true }).slice(-3), [
    [0x94, 0x47, 0], [0x90, 0x0b, 0], [0x91, 0x0b, 127],
  ]);
});

test('Метка дрона усиливает ровно один удар другого противника', () => {
  const s = newCombat({ drone: 1, fighter: 1, heavy: 0 }, { fuseDamage: false });
  s.phase = 'active';
  for (let i = 0; i < 221; i++) tick(s, .05, false);
  assert.equal(s.markedBy?.type, 'drone');
  assert.equal(s.hull, 95);
  for (let i = 0; i < 75; i++) tick(s, .05, false);
  assert.equal(s.hull, 83);
  assert.equal(s.markedBy, null);
});

test('Перехватчик уязвим на заходе, броненосец открывается при зарядке и теряет залп', () => {
  const s = newCombat({ drone: 0, fighter: 1, heavy: 1 }, { manualSystems: false });
  s.phase = 'active';
  for (let i = 0; i < 72; i++) tick(s, .05, false);
  const [fighter, heavy] = s.enemies;
  s.sector = fighter.x;
  s.lead = .5;
  tick(s, .05, true);
  assert.equal(fighter.hp, 3);
  s.x = heavy.x;
  s.y = heavy.y;
  action(s, 'cannon');
  assert.equal(heavy.hp, 2);
  action(s, 'gun-reload');
  while (!attackWindow(heavy)) tick(s, .05, false);
  assert.equal(attackWindow(fighter), true);
  s.sector = fighter.x;
  s.lead = clamp((fighter.y - .39) / .32);
  tick(s, .05, true);
  assert.equal(fighter.hp, 2);
  s.x = heavy.x;
  s.y = heavy.y;
  const originalAttack = heavy.attack;
  action(s, 'cannon');
  assert.equal(heavy.hp, 1);
  assert.ok(heavy.attack > originalAttack);
  assert.equal(attackWindow(heavy), false);
});

test('Пустая пушка ждёт отдельной команды зарядки, подписи переведены на EN и RU', () => {
  const s = newCombat();
  s.phase = 'active';
  action(s, 'cannon');
  action(s, 'cannon');
  assert.equal(s.shell, false);
  assert.equal(s.gunReload, 0);
  assert.equal(translate('en', s.message), 'Main cannon empty · reload with CUE');
  assert.equal(translate('ru', s.message), 'Главное орудие: нажми CUE для зарядки');
  assert.equal(action(s, 'gun-reload'), 'gun-reload-start');
  assert.deepEqual(combatLights(s, true).slice(6, 8), [[0x90, 0x0c, 127], [0x91, 0x0c, 127]]);
  assert.equal(translate('en', 'Захват {progress}%', { progress: 42 }), 'Locking 42%');
});
