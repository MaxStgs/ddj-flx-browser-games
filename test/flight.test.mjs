import {test} from 'node:test';
import assert from 'node:assert/strict';
import {jets, newFlight, fire, step, midiPad, createFlightMidiDecoder, crossfaderSpeed} from '../dist/flight.mjs';

test('полная ручная последовательность приводит к захвату', () => {
  const s = newFlight();
  step(s,1);
  assert.equal(s.time,0);
  const pulse = id => assert.ok(fire(s,jets.find(jet => jet.id === id)));
  pulse('left');
  pulse('ccw');
  step(s,8);
  pulse('cw');
  step(s,24.15);
  pulse('right');
  for (let i=0;i<1800;i++) step(s,1/60);
  assert.equal(s.phase,'docked');
  assert.equal(s.fuel,92);
  assert.equal(s.pulses,4);
});

test('быстрый контакт фиксирует причины отказа и блокирует тягу', () => {
  const s = {...newFlight(), phase:'flight', z:.5, vz:-.7};
  step(s,1);
  assert.equal(s.phase,'failed');
  assert.match(s.reason,/Скорость сближения/);
  assert.equal(fire(s,jets[0]),false);
  assert.equal(s.fuel,100);
});

test('топливо ограничивает импульсы, инерция сохраняется', () => {
  const s = {...newFlight(),fuel:2};
  assert.ok(fire(s,jets[0]));
  assert.equal(fire(s,jets[1]),false);
  step(s,.1);
  assert.equal(s.fuel,0);
  assert.ok(s.z < 14);
  assert.ok(s.x < 1.6);
});

test('DDJ-FLX4: обе деки, отпускание, SHIFT и другие режимы', () => {
  for (const jet of jets) {
    const channel = jet.deck === 1 ? 7 : 9;
    const note = jet.pad - 1;
    assert.deepEqual(midiPad([0x90+channel,note,127]),{jet,down:true});
    assert.deepEqual(midiPad([0x90+channel,note,0]),{jet,down:false});
    assert.deepEqual(midiPad([0x80+channel,note,64]),{jet,down:false});
    assert.deepEqual(midiPad([0x90+channel+1,note,0]),{jet,down:false});
    assert.equal(midiPad([0x90+channel+1,note,127]),null);
    assert.equal(midiPad([0x90+channel,note+16,127]),null);
  }
  assert.equal(midiPad([0xb7,0,127]),null);
  assert.equal(midiPad([0x97,0]),null);
});

test('рейс с контейнером проходим при половинном отклике и прежнем расходе', () => {
  const flight = newFlight(true);
  const pulse = id => assert.ok(fire(flight, jets.find(jet => jet.id === id)));
  pulse('left');
  pulse('ccw');
  assert.equal(flight.vx, -.06);
  assert.equal(flight.spin, -.75);
  step(flight, 8);
  pulse('cw');
  step(flight, 12);
  pulse('right');
  step(flight, 40);
  assert.equal(flight.phase, 'docked');
  assert.equal(flight.fuel, 92);
});

test('jog-диски разделяют поворот и сближение, фейдер задаёт абсолютную скорость', () => {
  const decode = createFlightMidiDecoder();
  const ids = data => decode(data).map(jet => jet.id);
  assert.deepEqual(ids([0xb0, 0x21, 76]), []);
  assert.deepEqual(ids([0xb0, 0x22, 76]), ['cw']);
  assert.deepEqual(ids([0xb0, 0x23, 40]), ['ccw']);
  assert.deepEqual(ids([0xb1, 0x21, 88]), ['forward']);
  assert.deepEqual(ids([0xb1, 0x21, 40]), ['back']);
  assert.equal(crossfaderSpeed([0xb6, 0x1f, 0]), -.36);
  assert.equal(crossfaderSpeed([0xb6, 0x1f, 64]), 0);
  assert.equal(crossfaderSpeed([0xb6, 0x1f, 127]), .36);
  assert.equal(crossfaderSpeed([0xb6, 0x3f, 64]), null);
  assert.deepEqual(ids([0xb6, 0x1f, 127]), []);
  assert.deepEqual(ids([0x97, 0x00, 127]), []);
});
