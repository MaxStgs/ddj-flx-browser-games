import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuelMeterMessages } from '../dist/flight-audio.mjs';

test('остаток топлива отображается на обеих шкалах DDJ-FLX4', () => {
  assert.deepEqual(fuelMeterMessages(100), [[0xb0, 2, 127], [0xb1, 2, 127]]);
  assert.deepEqual(fuelMeterMessages(0), [[0xb0, 2, 0], [0xb1, 2, 0]]);
  const middle = fuelMeterMessages(50)[0][2];
  assert.ok(middle > fuelMeterMessages(10)[0][2] && middle < 127);
});
