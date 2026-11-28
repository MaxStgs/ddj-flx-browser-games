import { flightText } from './flight-i18n.mjs';
let language = 'en';
const originalText = new WeakMap();
const translate = value => flightText(value, language);

import { createFlightAudio, fuelMeterMessages } from './flight-audio.mjs';
import { jets, limits, newFlight, randomStart, fire, checks, step, createFlightMidiDecoder, crossfaderSpeed } from './flight.mjs';

const el = id => document.getElementById(id);
const canvas = el('scope');
const ctx = canvas.getContext('2d');
const buttons = new Map();
const flashes = new Map();
const decoders = new Map();
const faderSpeeds = new Map();

const audio = createFlightAudio();
const meterLevels = new Map();
let pageActive = true;

function syncFuelMeters() {
  if (!access || !pageActive) return;
  for (const output of access.outputs.values()) {
    if (output.state !== 'connected' || !/FLX\s*-?\s*4/i.test(output.name ?? '')) continue;
    if (meterLevels.get(output) === flight.fuel) continue;
    try {
      for (const message of fuelMeterMessages(flight.fuel)) output.send(message);
      meterLevels.set(output, flight.fuel);
    } catch {
      // The port may disappear between enumeration and send.
      meterLevels.delete(output);
    }
  }
}

window.addEventListener('pagehide', () => {
  pageActive = false;
  for (const output of meterLevels.keys()) {
    if (output.state !== 'connected') continue;
    try {
      for (const message of fuelMeterMessages(0)) output.send(message);
    } catch {
      // The controller is already gone.
    }
  }
  meterLevels.clear();
});
window.addEventListener('pageshow', () => {
  pageActive = true;
  syncFuelMeters();
});

el('sound').onclick = async () => {
  el('sound').disabled = true;
  try {
    const on = await audio.toggle();
    el('sound').setAttribute('aria-pressed', String(on));
    text(el('sound'), on ? 'Выключить звук' : 'Включить звук');
  } catch {
    text(el('sound'), 'Звук недоступен');
  } finally {
    el('sound').disabled = false;
  }
};

function updateFaderWarning() {
  const speed = faderSpeeds.values().next().value;
  const beforeStart = route === 0 || flight.phase !== 'flight';
  const warning = beforeStart && faderSpeeds.size > 0 && speed !== 0;
  el('fader-warning').hidden = !warning;
  el('advance').disabled = warning;
  return warning;
}
let flight = newFlight();
let route = 0;
let startPosition = {};
let paused = false;
let pulses = [];
let firstFuel;
const assignments = [
  ['Проба сопел', 'Поверни jog или отклони кроссфейдер, чтобы проверить ввод. Перед стартом верни фейдер в центр.'],
  ['Свободный причал', 'Выровняй челнок и погаси дрейф до касания.'],
  ['Возврат тары', 'С контейнером каждый импульс меняет скорость вдвое слабее. Начинай торможение раньше.'],
];

function start(next, retry = false) {
  route = next;
  if (!retry) startPosition = route === 0 ? {} : randomStart(route === 2);
  flight = { ...newFlight(route === 2), ...startPosition };
  paused = false;
  pulses = [];
  flashes.clear();
  for (const id of decoders.keys()) decoders.set(id, createFlightMidiDecoder());
  el('report').hidden = true;
  el('reset').hidden = route === 0;
  el('advance').hidden = route !== 0;
  text(el('advance'), 'Начать смену');
  text(el('assignment'), assignments[route][0]);
  text(el('brief'), assignments[route][1]);
  text(el('hint'), route === 0 ? 'Сопла можно проверить до начала полёта.' : '');
  last = performance.now();
  render();
}


for (const [title, commands] of [
  ['ЛЕВЫЙ JOG · ПОВОРОТ', ['ccw', 'cw']],
  ['ПРАВЫЙ JOG · СБЛИЖЕНИЕ', ['forward', 'back']],
  ['КРОССФЕЙДЕР · СМЕЩЕНИЕ', ['left', 'right']],
]) {
  const group = document.createElement('div');
  group.className = 'deck';
  group.innerHTML = `<h3>${title}</h3><div class="pads"></div>`;
  el('decks').append(group);
  for (const jet of jets.filter(item => commands.includes(item.id))) {
    const button = document.createElement('button');
    button.className = 'pad';
    button.innerHTML = `<small>${jet.key.at(-1)}</small>${jet.label}`;
    button.onclick = () => activate(jet);
    group.lastElementChild.append(button);
    buttons.set(jet.id, button);
  }
}

function activate(jet) {
  if (document.hidden || paused) return;
  if (route > 0) {
    if (flight.phase === 'ready' && updateFaderWarning()) return;
    if (faderSpeeds.size && (jet.id === 'left' || jet.id === 'right')) return;
    if (!fire(flight, jet)) return;
    if (flight.pulses === 1 && faderSpeeds.size) flight.vx = 0;
    pulses.push({ time:flight.time, label:jet.label, vz:flight.vz, vx:flight.vx, spin:flight.spin });
  }
  if (route === 0) text(el('hint'), jet.label);
  if (route > 0) audio.jet(Boolean(jet.da));
  flashes.set(jet.id, performance.now() + 170);
}

document.addEventListener('keydown', event => {
  const jet = jets.find(item => item.key === event.code);
  if (!jet || event.altKey || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  if (!event.repeat) activate(jet);
});

let access;
const ports = new Map();
function refreshPorts() {
  const devices = [...access.inputs.values()].filter(port =>
    port.state === 'connected' && /FLX\s*-?\s*4/i.test(port.name ?? ''));
  const wasConnected = ports.size > 0;
  for (const [id, port] of ports) {
    if (devices.includes(port)) continue;
    port.onmidimessage = null;
    ports.delete(id);
    decoders.delete(id);
    faderSpeeds.delete(id);
  }
  for (const port of devices) {
    if (ports.has(port.id)) continue;
    ports.set(port.id, port);
    decoders.set(port.id, createFlightMidiDecoder());
    faderSpeeds.set(port.id, null);
    port.onmidimessage = event => {
      if (paused || document.hidden) return;
      const speed = crossfaderSpeed(event.data);
      if (speed !== null) {
        faderSpeeds.set(port.id, speed);
        if (port.id === faderSpeeds.keys().next().value) {
          if (flight.phase === 'flight') flight.vx = speed;
          text(el('input-log'), `Кроссфейдер · ${speed.toFixed(2)} м/с`);
          if (route === 0) text(el('hint'), `Боковая скорость · ${speed.toFixed(2)} м/с`);
          updateFaderWarning();
        }
        return;
      }
      const commands = decoders.get(port.id)(event.data);
      const bytes = [...event.data].map(byte => byte.toString(16).padStart(2, '0').toUpperCase());
      el('input-log').textContent = 'MIDI · ' + bytes.join(' ') +
        (commands.length ? ' · ' + commands[0].label : '');
      for (const command of commands) activate(command);
    };
  }
  if (wasConnected && !devices.length && flight.phase === 'flight') {
    paused = true;
    el('advance').hidden = false;
    text(el('advance'), 'Продолжить полёт');
    text(el('hint'), 'Пульт отключён. Подключи его снова или продолжи с клавиатуры.');
  }
  updateFaderWarning();
  text(el('midi-status'), devices.length ? 'Подключён · ' + devices[0].name : 'DDJ‑FLX4 не найден · проверь USB');
}
el('midi').onclick = async () => {
  if (!navigator.requestMIDIAccess) {
    text(el('midi-status'), 'Открой localhost в Chrome или Edge с поддержкой Web MIDI');
    return;
  }
  el('midi').disabled = true;
  try {
    access ??= await navigator.requestMIDIAccess({sysex:false});
    access.onstatechange = event => {
      if (event.port?.type === 'output' && event.port.state === 'disconnected') {
        meterLevels.delete(event.port);
      }
      refreshPorts();
      syncFuelMeters();
    };
    refreshPorts();
    syncFuelMeters();
  } catch (error) {
    text(el('midi-status'), 'Нет доступа к MIDI · ' + error.name);
  } finally {
    el('midi').disabled = false;
  }
};

el('reset').onclick = () => start(route, true);
el('advance').onclick = () => {
  if (paused) {
    paused = false;
    last = performance.now();
    el('advance').hidden = true;
  } else {
    start(route === 2 ? 0 : route + 1);
  }
};

function showReport() {
  const success = flight.phase === 'docked';
  if (success && route === 1) firstFuel = flight.fuel;
  el('report').hidden = false;
  text(el('result'), success && route === 2
    ? `Смена завершена. Расход на свободном причале — ${100-firstFuel}%, с контейнером — ${100-flight.fuel}%.`
    : `${success ? 'Захват выполнен' : 'Рейс завершён'} · Остаток топлива ${flight.fuel}%`);
  text(el('contact'), `Дистанция ${flight.z.toFixed(2)} м · Смещение ${flight.x.toFixed(2)} м · Сближение ${(-flight.vz).toFixed(2)} м/с · Дрейф ${flight.vx.toFixed(2)} м/с · Угол ${flight.angle.toFixed(1)}° · Вращение ${flight.spin.toFixed(1)}°/с`);
  el('history').replaceChildren(...pulses.slice(-6).map(pulse => {
    const row = document.createElement('li');
    text(row, `${pulse.time.toFixed(1)} с · ${pulse.label} · сближение ${(-pulse.vz).toFixed(2)} м/с · дрейф ${pulse.vx.toFixed(2)} м/с · вращение ${pulse.spin.toFixed(1)}°/с`);
    return row;
  }));
  if (success) {
    el('advance').hidden = false;
    text(el('advance'), route === 1 ? 'Продолжить смену' : 'Новая смена');
  }
}

const metrics = [
  ['Дистанция по оси','z','м',2], ['Сближение','vz','м/с',2,-1],
  ['Смещение','x','м',2], ['Дрейф вбок','vx','м/с',2],
  ['Угол','angle','°',1], ['Поворот','spin','°/с',1],
].map(([label,key,unit,precision,sign=1]) => {
  const row = document.createElement('div');
  row.className = 'metric';
  row.innerHTML = `<span>${label}</span><strong></strong>`;
  el('metrics').append(row);
  return { value:row.lastElementChild,key,unit,precision,sign };
});
const tolerances = [
  `≤ ${limits.x} м`, `≤ ${limits.vx} м/с`, `0…${limits.vz} м/с`,
  `≤ ${limits.angle}°`, `≤ ${limits.spin}°/с`,
];
const checkRows = checks(flight).map(({label}, i) => {
  const li = document.createElement('li');
  li.innerHTML = `<span>${label} ${tolerances[i]}</span><strong></strong>`;
  el('checks').append(li);
  return li.lastElementChild;
});

function text(node, value) {
  originalText.set(node, value);
  const translated = translate(value);
  if (node.textContent !== translated) node.textContent = translated;
}
function render(now = performance.now()) {
  updateFaderWarning();
  syncFuelMeters();
  for (const {value,key,unit,precision,sign} of metrics) {
    text(value, (flight[key]*sign).toFixed(precision) + ' ' + unit);
  }
  checks(flight).forEach(({ok}, i) => {
    checkRows[i].dataset.ok = ok;
    text(checkRows[i], ok ? 'Норма' : 'Вне');
  });
  el('fuel').value = flight.fuel;
  text(el('fuel-value'), flight.fuel + '%');
  const time = Math.floor(flight.time);
  text(el('clock'), [Math.floor(time/60),time%60].map(n => String(n).padStart(2,'0')).join(':'));
  const phases = { ready:'Ожидание первого импульса', flight:'Ручное сближение', docked:'Стыковка выполнена', failed:'Миссия завершена' };
  text(el('phase'), paused ? 'Пауза' : route === 0 ? 'Проверка управления' : phases[flight.phase]);
  el('phase').dataset.ok = flight.phase === 'failed' ? 'false' : 'true';
  if (route > 0 && !paused) text(el('hint'), flight.phase === 'failed' ? flight.reason :
    flight.phase === 'docked' ? `Топливо: ${flight.fuel}% · Импульсы: ${flight.pulses}` :
    flight.fuel === 0 ? 'Топливо исчерпано. Челнок движется по инерции.' :
    flight.z < 3 ? 'Ближняя зона. Проверь допуски перед контактом.' :
    'Выровняй челнок по оси и погаси скорость перед контактом.');
  for (const [id,button] of buttons) button.classList.toggle('active', flashes.get(id) > now);
  draw(now);
}

function draw(now) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(w*dpr), pixelHeight = Math.round(h*dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const cx = w/2;
  const top = 67;
  const scale = Math.min((h-top-34)/17, w/19);
  const line = (x1,y1,x2,y2) => {
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
  };
  ctx.strokeStyle = '#182b39';
  for (let x = cx % 24; x < w; x += 24) line(x,0,x,h);
  for (let y = top % 24; y < h; y += 24) line(0,y,w,y);
  ctx.fillStyle = '#0d2630';
  ctx.fillRect(cx-scale,top,scale*2,h-top);
  ctx.strokeStyle = '#407b80';
  ctx.setLineDash([5,7]);
  line(cx,top,cx,h);
  ctx.setLineDash([]);
  ctx.fillStyle = '#9eafbf';
  ctx.font = '13px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(translate('СТАНЦИЯ'),cx,23);
  ctx.strokeStyle = '#66e4ce';
  ctx.strokeRect(cx-43,31,86,24);
  ctx.fillStyle = '#244555';
  ctx.fillRect(cx-110,36,62,14);
  ctx.fillRect(cx+48,36,62,14);
  ctx.strokeRect(cx-10,55,20,11);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8198aa';
  for (const m of [5,10,15]) {
    const y = top+m*scale;
    line(cx-7,y,cx+7,y);
    ctx.fillText(translate(m+' м'),12,y+4);
  }
  const x = Math.max(24,Math.min(w-24,cx+flight.x*scale));
  const y = Math.max(top+9,Math.min(h-28,top+flight.z*scale));
  ctx.strokeStyle = '#ffbf74';
  if (flight.phase === 'flight') {
    const px = x + flight.vx * scale * 4;
    const py = y + flight.vz * scale * 4;
    line(x,y,px,py);
    ctx.fillText(translate('4 с'),px+5,py-5);
  }
  if (route > 0 && flight.z < 3) {
    const sightX = w - 77;
    const sightY = h - 52;
    ctx.fillStyle = '#101923';
    ctx.fillRect(sightX-62,sightY-40,124,83);
    ctx.strokeStyle = '#407b80';
    ctx.strokeRect(sightX-62,sightY-40,124,83);
    line(sightX,sightY-14,sightX,sightY+23);
    ctx.fillStyle = '#b9eee7';
    ctx.textAlign = 'center';
    ctx.fillText(translate('ВИЗИР'),sightX,sightY-22);
    ctx.save();
    ctx.translate(sightX + Math.max(-48,Math.min(48,flight.x*65)),sightY);
    ctx.rotate(flight.angle * Math.PI / 180);
    ctx.strokeStyle = '#66e4ce';
    line(-10,0,10,0);
    ctx.restore();
    if (flight.vz < 0) {
      const projected = flight.x + flight.vx * Math.max(0,flight.z-limits.z) / -flight.vz;
      ctx.fillStyle = '#ffbf74';
      ctx.fillRect(sightX+Math.max(-48,Math.min(48,projected*65))-2,sightY+12,4,4);
    } else {
      ctx.fillText(translate('Удаление'),sightX,sightY+30);
    }
  }
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(flight.angle*Math.PI/180);
  ctx.fillStyle = '#b9eee7';
  ctx.beginPath();
  ctx.moveTo(0,-13); ctx.lineTo(7,-3); ctx.lineTo(14,11);
  ctx.lineTo(-14,11); ctx.lineTo(-7,-3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#0c4654';
  ctx.fillRect(-3,-5,6,6);
  ctx.fillStyle = '#ffbf74';
  if (flashes.get('forward') > now) ctx.fillRect(-3,12,6,8);
  if (flashes.get('back') > now) ctx.fillRect(-3,-21,6,7);
  if (flashes.get('left') > now) ctx.fillRect(14,6,8,4);
  if (flashes.get('right') > now) ctx.fillRect(-22,6,8,4);
  if (flashes.get('ccw') > now) ctx.fillRect(8,-7,7,4);
  if (flashes.get('cw') > now) ctx.fillRect(-15,-7,7,4);
  ctx.restore();
}

let last = performance.now();
document.addEventListener('visibilitychange', () => { last = performance.now(); });
function frame(now) {
  if (!document.hidden) {
    const previous = flight.phase;
    if (!paused) step(flight, Math.max(0,Math.min(.05,(now-last)/1000)));
    if (previous === 'flight' && flight.phase !== previous) showReport();
    audio.beacon(flight.z, !paused && flight.phase === 'flight' && flight.vz < 0);
    render(now);
  }
  last = now;
  requestAnimationFrame(frame);
}
function applyLanguage() {
  document.documentElement.lang = language;
  document.title = translate('На причале · Пульт челнока');
  canvas.setAttribute('aria-label', translate('Положение челнока относительно стыковочного узла'));
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const original = originalText.get(node.parentNode) ?? originalText.get(node) ?? node.data;
    originalText.set(node, original);
    const content = original.trim();
    if (content) node.data = original.replace(content, translate(content));
  }
  el('language').value = language;
}

el('language').onchange = event => {
  language = event.target.value;
  applyLanguage();
  render();
};

start(0);
applyLanguage();
requestAnimationFrame(frame);
