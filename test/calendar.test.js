import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIsoMinute } from '../server/util.js';

test('pickup dates honor Gregorian leap years and month boundaries', () => {
  for (const day of ['2000-02-29', '2028-02-29', '2100-02-28', '2027-04-30', '2027-12-31']) {
    for (const time of ['00:00', '23:59']) assert.equal(isIsoMinute(day + 'T' + time), true, day);
  }
  for (const day of ['1900-02-29', '2100-02-29', '2028-02-30', '2027-04-31', '2027-00-01', '2027-12-00']) {
    assert.equal(isIsoMinute(day + 'T12:00'), false, day);
  }
});

test('a pickup minute cannot roll forward into the next day', () => {
  for (const time of ['24:00', '24:01', '12:60', '9:30', '10:00Z']) {
    assert.equal(isIsoMinute('2027-12-31T' + time), false, time);
  }
});
