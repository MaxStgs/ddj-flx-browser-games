import { translate } from './combat-i18n.mjs';
import { enableAudio, playCannonAudio, playCombatCue, setCabinAmbience, setReloadMotor } from './combat-audio.mjs';
import { action, attackWindow, beltY, clamp, combatLights, combatMidi, defaultCounts, keyboardMidi, newCombat, noteBindings, tick, weapons } from './combat.mjs';

const el = id => document.getElementById(id);
let language = 'en';
const t = (key, values) => translate(language, key, values);
const staticText = [];
const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
for (let node = walker.nextNode(); node; node = walker.nextNode()) {
  const key = node.data.trim();
  if (/[А-Яа-яЁё]/.test(key)) staticText.push({ node, source: node.data, key });
}
const staticLabels = [...document.querySelectorAll('[aria-label]')]
  .map(node => ({ node, label: node.getAttribute('aria-label') }));
let midiNotice = ['Компьютерная клавиатура и мышь'];

function renderLanguage() {
  document.documentElement.lang = language;
  for (const { node, source, key } of staticText) node.data = source.replace(key, t(key));
  for (const { node, label } of staticLabels) node.setAttribute('aria-label', t(label));
  for (const button of document.querySelectorAll('.language')) {
    button.textContent = language === 'en' ? 'EN / RU' : 'RU / EN';
    button.setAttribute('aria-label', language === 'en' ? 'Switch to Russian' : 'Switch to English');
  }
  renderMapping();
  refreshSetup();
  renderMidiStatus();
  renderStartLabel();
  renderResult();
  renderControls();
}

for (const button of document.querySelectorAll('.language')) {
  button.onclick = () => {
    language = language === 'en' ? 'ru' : 'en';
    renderLanguage();
  };
}
const canvas = el('view');
const ctx = canvas.getContext('2d');
const keys = new Set();
const controllerButtons = new Map();
let state = newCombat({ drone: 1, fighter: 1, heavy: 1 }, { manualSystems: false, fuseDamage: false });
const setup = el('setup');
const weaponPanels = [...document.querySelectorAll('[data-weapon-fuse]')];

const audioButtons = [...document.querySelectorAll('.audio-start')];

async function startAmbience() {
  if (!await enableAudio()) return;
  setCabinAmbience(true);
  for (const button of audioButtons) button.hidden = true;
  window.removeEventListener('pointerdown', startAmbience, true);
  window.removeEventListener('click', startAmbience, true);
  window.removeEventListener('keydown', startAmbience, true);
}

for (const button of audioButtons) button.onclick = startAmbience;
window.addEventListener('pointerdown', startAmbience, true);
window.addEventListener('click', startAmbience, true);
window.addEventListener('keydown', startAmbience, true);
window.addEventListener('pageshow', startAmbience);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void startAmbience();
});
void startAmbience();

let pointerBurst = false;
let access;
let ports = [];
let outputs = [];
const sentLights = new Map();
const shotLightUntil = { cannon: 0, missile: 0 };
let split = 60;
let learning = false;
const heldNotes = new Map();
const enemyTypes = Object.keys(defaultCounts);

function counts() {
  return Object.fromEntries(enemyTypes.map(type => [type, clamp(Math.trunc(el('count-' + type).valueAsNumber || 0), 0, 12)]));
}

function refreshSetup() {
  const total = Object.values(counts()).reduce((sum, count) => sum + count, 0);
  el('total').textContent = t('Целей: {count}', { count: total });
  el('start').disabled = total === 0;
  if (state.phase === 'ready') setText('score', '0 / ' + total);
}

for (const type of enemyTypes) {
  const input = el('count-' + type);
  input.oninput = refreshSetup;
  input.onchange = () => { input.value = counts()[type]; refreshSetup(); };
}
for (const button of document.querySelectorAll('[data-counts]')) {
  button.onclick = () => {
    const values = button.dataset.counts.split(',');
    enemyTypes.forEach((type, index) => { el('count-' + type).value = values[index]; });
    refreshSetup();
  };
}

const noteLabels = {
  cannon: 'Выстрел', 'gun-reload': 'Перезарядка пушки', 'gun-left': 'Прицел влево', 'gun-right': 'Прицел вправо',
  'gun-up': 'Прицел вверх', 'gun-down': 'Прицел вниз', radar: 'Радар', missile: 'Ракета',
  'sector-left': 'Сектор влево', 'sector-right': 'Сектор вправо', 'lead-up': 'Упреждение вверх',
  'lead-down': 'Упреждение вниз', burst: 'Очередь', cool: 'Охлаждение', reload: 'Перезарядка пулемёта',
  'repair:radar': 'Предохранитель радара', 'repair:feed': 'Предохранитель подачи', 'repair:gun': 'Предохранитель орудия',
};

function noteName(pitch) {
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return names[pitch % 12] + (Math.floor(pitch / 12) - 1);
}

function renderMapping() {
  setText('split', learning ? t('Нажми первую клавишу правой зоны') : 'MIDI ' + split + ' · ' + noteName(split));
  el('learn').textContent = t(learning ? 'Отменить назначение' : 'Назначить разделение');
  el('notes').replaceChildren(...['Левая зона', 'Правая зона'].map((title, side) => {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = t(title);
    const list = document.createElement('ul');
    const offsets = Object.keys(noteBindings).map(Number).sort((a, b) => a - b);
    for (const offset of offsets.filter(value => Number(value >= 0) === side)) {
      const item = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = noteName(split + offset);
      item.append(name, t(noteLabels[noteBindings[offset]]));
      list.append(item);
    }
    section.append(heading, list);
    return section;
  }));
}

el('learn').onclick = () => {
  learning = !learning;
  heldNotes.clear();
  renderMapping();
};

function handleNote(data, port) {
  const note = keyboardMidi(data);
  if (!note) return;
  const id = port + '/' + note.channel + '/' + note.pitch;
  if (!note.down) {
    heldNotes.delete(id);
    return;
  }
  if (heldNotes.has(id)) return;
  if (learning) {
    if (note.pitch < 6 || note.pitch > 116) return;
    split = note.pitch;
    learning = false;
    heldNotes.clear();
    heldNotes.set(id, null);
    renderMapping();
    return;
  }
  const command = noteBindings[note.pitch - split];
  if (!command || setup.open || state.phase !== 'active') return;
  heldNotes.set(id, command);
  dispatch(command);
}


const commands = {
  KeyQ: 'radar', Digit1: 'missile', KeyC: 'cool', KeyR: 'reload', KeyF: 'gun-reload', Enter: 'cannon',
  Digit5: 'repair:radar', Digit6: 'repair:feed', Digit7: 'repair:gun',
};
const playKeys = new Set([...Object.keys(commands), 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
window.addEventListener('keydown', event => {
  if (setup.open || !playKeys.has(event.code) || state.phase !== 'active' ||
      (event.target instanceof HTMLInputElement && event.code.startsWith('Arrow')) ||
      (event.target instanceof HTMLButtonElement && ['Enter', 'Space'].includes(event.code))) return;
  event.preventDefault();
  keys.add(event.code);
  if (!event.repeat && commands[event.code]) dispatch(commands[event.code]);
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); heldNotes.clear(); pointerBurst = false; });
canvas.addEventListener('pointermove', event => {
  if (state.phase !== 'active') return;
  const bounds = canvas.getBoundingClientRect();
  const { left, top, width, height } = scopeArea(bounds.width, bounds.height);
  state.x = clamp((event.clientX - bounds.left - left) / width);
  state.y = clamp((event.clientY - bounds.top - top) / height);
});
for (const button of document.querySelectorAll('[data-command]')) {
  button.onclick = () => dispatch(button.dataset.command);
}
for (const axis of ['sector', 'lead']) el(axis).oninput = () => { state[axis] = Number(el(axis).value); };
const burst = el('burst');
burst.onpointerdown = event => {
  if (event.button !== 0) return;
  burst.setPointerCapture(event.pointerId);
  pointerBurst = true;
};
burst.onlostpointercapture = () => { pointerBurst = false; };
burst.onkeydown = event => {
  if (event.code === 'Space') { event.preventDefault(); keys.add('Space'); }
};
burst.onblur = () => keys.delete('Space');

function dispatch(command) {
  const { shell } = state;
  const cue = action(state, command);
  if (cue) playCombatCue(cue);
  if (cue === 'missile-launch') shotLightUntil.missile = performance.now() + 3000;
  if (shell && !state.shell) {
    shotLightUntil.cannon = performance.now() + 3000;
    playCannonAudio();
  }
}

function startFlight() {
  shotLightUntil.cannon = shotLightUntil.missile = 0;
  const { x, y, sector, lead } = state;
  state = Object.assign(newCombat(counts(), {
    manualSystems: el('manual-systems').checked,
    fuseDamage: el('fuse-damage').checked,
  }), { x, y, sector, lead, phase: 'active' });
  keys.clear();
  heldNotes.clear();
  learning = false;
  renderMapping();
  pointerBurst = false;
  el('overlay').hidden = true;
  el('manual-panel').hidden = !state.manualSystems;
  el('fuses-panel').hidden = !state.fuseDamage;
  setup.close();
  canvas.focus();
}

function renderStartLabel() {
  setText('start', t(state.phase === 'active' ? 'Перезапустить вылет' : 'Начать вылет'));
}

function openSetup() {
  if (setup.open) return;
  keys.clear();
  heldNotes.clear();
  pointerBurst = false;
  renderStartLabel();
  setup.showModal();
  setReloadMotor(false);
}

el('start').onclick = () => { if (Object.values(counts()).some(Boolean)) startFlight(); };
el('reset').onclick = openSetup;
el('open-setup').onclick = openSetup;
el('close-setup').onclick = () => setup.close();
setup.onclose = () => {
  learning = false;
  renderMapping();
  if (state.phase === 'active') {
    canvas.focus();
    setReloadMotor(state.gunReload > 0);
  }
};

function renderMidiLights(now, clear = false) {
  if (!outputs.length) return;
  const blink = Math.floor(now / 375) % 2 === 0;
  const messages = combatLights(clear ? { phase: 'ready', fuses: state.fuses } : state, blink, {
    cannon: !clear && now < shotLightUntil.cannon,
    missile: !clear && now < shotLightUntil.missile,
  });
  for (const port of outputs) {
    if (port.state !== 'connected') continue;
    const previous = sentLights.get(port.id) ?? [];
    try {
      messages.forEach((message, index) => {
        const last = previous[index];
        if (clear || !last || message.some((byte, offset) => byte !== last[offset])) {
          port.send(message);
          previous[index] = message;
        }
      });
      sentLights.set(port.id, previous);
    } catch {
      // A port can disappear while a frame is updating its lights.
      sentLights.delete(port.id);
    }
  }
}

window.addEventListener('pagehide', () => renderMidiLights(performance.now(), true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) renderMidiLights(performance.now(), true);
});

function bindMidi() {
  outputs = [...access.outputs.values()].filter(port => port.state === 'connected' && /flx.?4/i.test(port.name ?? ''));
  sentLights.clear();
  for (const port of ports) {
    port.onmidimessage = null;
    if (port.state === 'disconnected') {
      controllerButtons.delete(port.id);
      for (const id of heldNotes.keys()) if (id.startsWith(port.id + '/')) heldNotes.delete(id);
    }
  }
  ports = [...access.inputs.values()].filter(port => port.state === 'connected');
  for (const port of ports) {
    port.onmidimessage = ({ data }) => {
      el('input-log').textContent = 'MIDI · ' + Array.from(data, value => value.toString(16).padStart(2, '0').toUpperCase()).join(' ');
      if (!/flx.?4/i.test(port.name ?? '')) {
        handleNote(data, port.id);
        return;
      }
      if ((data[0] === 0x96 && data[1] === 0x63) ||
          ([0x90, 0x91].includes(data[0]) && [0x0b, 0x0c, 0x1b].includes(data[1])) ||
          ([0x94, 0x95].includes(data[0]) && data[1] === 0x47)) {
        sentLights.clear();
      }
      const message = combatMidi(data);
      if (!message) return;
      if (message.axis === 'jog') state.x = clamp(state.x + message.value * .008);
      else if (message.axis === 'belt-jog') state.sector = clamp(state.sector + message.value * .008);
      else if (message.axis) state[message.axis] = message.value;
      else {
        const held = controllerButtons.get(port.id) ?? {};
        const key = (data[0] & 0x0f) === 9 ? data[1] : message.button;
        if (!setup.open && message.button !== 'burst' && message.down && !held[key]) {
          dispatch(message.button);
        }
        held[key] = message.down;
        controllerButtons.set(port.id, held);
      }
    };
  }
  if (ports.length) setMidiStatus('Подключён · {ports}', { ports: ports.map(port => port.name || 'MIDI').join(', ') });
  else setMidiStatus('MIDI-устройства не найдены');
}
function setMidiStatus(key, values) {
  midiNotice = [key, values];
  renderMidiStatus();
}

function renderMidiStatus() {
  const status = t(...midiNotice);
  setText('midi-status', status);
  setText('setup-midi-status', status);
}

el('midi').onclick = el('setup-midi').onclick = async () => {
  el('midi').disabled = el('setup-midi').disabled = true;
  try {
    if (!navigator.requestMIDIAccess) {
      setMidiStatus('Открой localhost в Chrome или Edge');
      return;
    }
    access ??= await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = bindMidi;
    bindMidi();
  } catch (error) {
    setMidiStatus('Доступ к MIDI: {error}', { error: error.name });
  } finally {
    el('midi').disabled = el('setup-midi').disabled = false;
  }
};

function setText(id, value) {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
}

function renderControls() {
  const s = state;
  const seconds = Math.floor(s.time);
  setText('clock', [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':'));
  if (s.phase !== 'ready') setText('score', s.hits + ' / ' + s.encounters.length);
  setText('event', t(s.message, { target: t(weapons[s.messageTarget]?.name ?? '') }));
  el('mark').hidden = !s.markedBy;
  el('hull').value = s.hull;
  el('heat').value = s.heat;
  setText('hull-text', s.hull + '%');
  setText('heat-text', s.jammed ? t('{heat}% · перегрев', { heat: Math.round(s.heat) }) : Math.round(s.heat) + '%');
  setText('radar-state', t(!s.fuses.radar ? 'Обрыв' : !s.radar ? 'Радар выкл.' :
    s.lock >= 1 ? 'Цель захвачена' : s.target ? 'Захват {progress}%' : 'Поиск',
  { progress: Math.floor(s.lock * 100) }));
  setText('ammo', !s.fuses.feed ? t('Подача выбита') : s.reload ? t('Зарядка') : s.ammo + ' / 18');
  setText('shell', t(!s.fuses.gun ? 'Пушка отключена' : s.gunReload ? 'Зарядка' : s.shell ? 'Заряжено' : 'Пусто · нажми CUE'));
  for (const panel of weaponPanels) panel.classList.toggle('weapon-offline', !s.fuses[panel.dataset.weaponFuse]);
  el('sector').value = s.sector;
  el('lead').value = s.lead;
  for (const button of document.querySelectorAll('[data-command]')) {
    const command = button.dataset.command;
    const fuse = command.startsWith('repair:') ? command.slice(7) : null;
    if (fuse) {
      setText('fuse-' + fuse, t(s.repairs[fuse] ? 'Установка' : s.fuses[fuse] ? 'В строю' : 'Выбит'));
      button.classList.toggle('broken', !s.fuses[fuse]);
    }
    button.disabled = s.phase !== 'active' || Boolean(fuse && (s.fuses[fuse] || s.repairs[fuse])) ||
      (command === 'cool' && Boolean(s.cool)) || (command === 'reload' && (!s.fuses.feed || Boolean(s.reload) || s.ammo === 18)) ||
      (command === 'gun-reload' && (!s.fuses.gun || Boolean(s.gunReload) || s.shell));
  }
  const finished = s.phase === 'lost' || s.phase === 'won';
  if (finished && el('overlay').hidden) {
    setReloadMotor(false);
    el('overlay').hidden = false;
    renderResult();
    el('open-setup').focus();
  }
}

function renderResult() {
  const s = state;
  if (s.phase !== 'won' && s.phase !== 'lost') return;
  setText('brief', t(s.phase === 'won' ? 'Орбита защищена' : 'Челнок потерян'));
  setText('objective', t('Уничтожено целей: {hits} из {total}. Корпус: {hull}%.', {
    hits: s.hits, total: s.encounters.length, hull: s.hull,
  }));
  setText('open-setup', t('Новый вылет'));
}

function scopeArea(width, height) {
  return { left: 20, top: 24, width: width - 40, height: height - 48 };
}

function line(x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function renderScope() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const s = state;
  const { left, top, width: w, height: h } = scopeArea(width, height);
  const tube = ctx.createLinearGradient(0, 0, 0, height);
  tube.addColorStop(0, '#041004');
  tube.addColorStop(.5, '#091809');
  tube.addColorStop(1, '#000400');
  ctx.fillStyle = tube;
  ctx.fillRect(0, 0, width, height);
  ctx.lineWidth = 1;
  ctx.strokeStyle = s.radar ? '#53f44fc7' : '#37793aba';
  ctx.shadowColor = '#48ff46';
  ctx.shadowBlur = s.radar ? 5 : 0;
  const cell = Math.max(22, Math.round(height / 12));
  for (let x = (width % cell) / 2; x < width; x += cell) line(x, 0, x, height);
  for (let y = (height % cell) / 2; y < height; y += cell) line(0, y, width, y);
  ctx.shadowBlur = 0;
  ctx.save();
  ctx.translate(left, top);
  const sx = s.sector * w;
  const sy = beltY(s) * h;
  ctx.strokeStyle = '#8dde9cbb';
  ctx.setLineDash([5, 5]);
  ctx.strokeRect(sx - .105 * w, sy - .067 * h, .21 * w, .134 * h);
  ctx.setLineDash([]);
  for (const enemy of s.enemies) {
    const { color, name, hp } = weapons[enemy.type];
    const x = enemy.x * w, y = enemy.y * h;
    const sides = enemy.type === 'drone' ? 20 : enemy.type === 'fighter' ? 4 : 6;
    const size = enemy.type === 'heavy' ? 20 : 13;
    ctx.fillStyle = '#051008';
    const open = attackWindow(enemy);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    if (!open && enemy.type !== 'drone') ctx.setLineDash([3, 4]);
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = -Math.PI / 2 + i * Math.PI * 2 / sides;
      const px = x + Math.cos(angle) * size, py = y + Math.sin(angle) * size;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    if (enemy === s.target) {
      ctx.strokeStyle = '#75ff65';
      ctx.shadowColor = '#59ff43';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x, y, size + 6, -Math.PI / 2, Math.PI * 2 * Math.max(.08, s.lock) - Math.PI / 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.lineWidth = 1;
    ctx.fillStyle = color;
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    const countdown = t('{seconds} с', { seconds: Math.max(0, enemy.attack - enemy.age).toFixed(1) });
    const status = t(enemy.type === 'drone' ? 'Метка через {time}' :
      enemy.type === 'fighter' ? (open ? 'Атака через {time}' : 'Вне захода') :
      (open ? 'Залп через {time}' : 'Броня закрыта'), { time: countdown });
    ctx.fillText(t(name) + (hp > 1 ? ' · ' + enemy.hp : ''), x, y + size + 13);
    ctx.fillText(status, x, y + size + 27);
  }
  const cx = s.x * w, cy = s.y * h;
  ctx.strokeStyle = '#e0ffc1';
  ctx.strokeRect(cx - 8, cy - 8, 16, 16);
  line(cx - 20, cy, cx - 8, cy);
  line(cx + 8, cy, cx + 20, cy);
  line(cx, cy - 20, cx, cy - 8);
  line(cx, cy + 8, cx, cy + 20);
  for (const shot of s.shots) {
    ctx.strokeStyle = shot.color;
    ctx.lineWidth = 2;
    line(w * .5, h, shot.x * w, shot.y * h);
  }
  ctx.lineWidth = 1;
  ctx.fillStyle = '#c2ffd2';
  for (const missile of s.missiles) ctx.fillRect(missile.x * w - 3, missile.y * h - 3, 6, 6);
  ctx.restore();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  if (state.phase === 'active' && !setup.open) {
    const midi = new Set(heldNotes.values());
    const axis = (positive, negative) => Number(positive) - Number(negative);
    state.x = clamp(state.x + axis(keys.has('ArrowRight') || midi.has('gun-right'), keys.has('ArrowLeft') || midi.has('gun-left')) * dt * .55);
    state.y = clamp(state.y + axis(keys.has('ArrowDown') || midi.has('gun-down'), keys.has('ArrowUp') || midi.has('gun-up')) * dt * .55);
    state.sector = clamp(state.sector + axis(midi.has('sector-right'), midi.has('sector-left')) * dt * .55);
    state.lead = clamp(state.lead + axis(midi.has('lead-down'), midi.has('lead-up')) * dt * 1.4);

    tick(state, dt, midi.has('burst') || pointerBurst || keys.has('Space') || [...controllerButtons.values()].some(held => held.burst), playCombatCue);
  }
  if (!document.hidden) renderMidiLights(now);
  renderScope();
  renderControls();
  requestAnimationFrame(frame);
}
renderLanguage();
openSetup();
requestAnimationFrame(frame);
