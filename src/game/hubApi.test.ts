import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUB_BASE_URL,
  normalizeScoreValue,
  reportMatchPlay,
  sanitizePlayerName,
  submitHubScore,
} from './hubApi';
import {
  AIM_SENS_DEFAULT,
  AIM_SENS_MAX,
  AIM_SENS_MIN,
  clampAimSensitivity,
  computeTargetPixelRatio,
  computeTouchAimDelta,
  mapJoystickVector,
} from './settings';

test('sanitizePlayerName strips unsafe chars, trims, and caps length at 24', () => {
  assert.equal(sanitizePlayerName('  <Nabil>&"Ops\'`  '), 'NabilOps');
  assert.equal(sanitizePlayerName('A'.repeat(40)).length, 24);
  assert.equal(sanitizePlayerName('\u0000\u001f   '), '');
});

test('normalizeScoreValue ensures finite non-negative integer', () => {
  assert.equal(normalizeScoreValue(150.9), 150);
  assert.equal(normalizeScoreValue(-20), 0);
  assert.equal(normalizeScoreValue(Number.NaN), 0);
  assert.equal(normalizeScoreValue(Number.POSITIVE_INFINITY), 0);
  assert.equal(normalizeScoreValue(2_000_000_000), 1_000_000_000);
});

test('clampAimSensitivity enforces bounds, step rounding, and fallback', () => {
  assert.equal(clampAimSensitivity(0.1), AIM_SENS_MIN);
  assert.equal(clampAimSensitivity(5.0), AIM_SENS_MAX);
  assert.equal(clampAimSensitivity(1.24), 1.2);
  assert.equal(clampAimSensitivity(Number.NaN), AIM_SENS_DEFAULT);
});

test('computeTargetPixelRatio caps pixel ratio for software GL and mobile', () => {
  assert.equal(computeTargetPixelRatio(3, true, false, false), 1);
  assert.equal(computeTargetPixelRatio(3, false, true, true), 1.25);
  assert.equal(computeTargetPixelRatio(3, false, true, false), 1.5);
  assert.equal(computeTargetPixelRatio(3, false, false, false), 2);
  assert.equal(computeTargetPixelRatio(1, false, true, false), 1);
});

test('computeTouchAimDelta scales with sensitivity and slows during ADS', () => {
  const hip = computeTouchAimDelta(10, -5, 1.0, false);
  const ads = computeTouchAimDelta(10, -5, 1.0, true);
  const doubleSens = computeTouchAimDelta(10, -5, 2.0, false);

  assert.ok(hip.yawDelta < 0);
  assert.ok(hip.pitchDelta > 0);
  assert.ok(Math.abs(ads.yawDelta) < Math.abs(hip.yawDelta));
  assert.ok(Math.abs(doubleSens.yawDelta - hip.yawDelta * 2) < 1e-8);
});

test('mapJoystickVector applies deadzone, clamps radius, and triggers forward sprint', () => {
  const dead = mapJoystickVector(3, 3, 50);
  assert.equal(dead.x, 0);
  assert.equal(dead.y, 0);
  assert.equal(dead.sprint, false);

  const forwardSprint = mapJoystickVector(0, -80, 50);
  assert.equal(forwardSprint.visualY, -50);
  assert.ok(forwardSprint.y > 0.99);
  assert.equal(forwardSprint.sprint, true);

  const backwardFull = mapJoystickVector(0, 80, 50);
  assert.ok(backwardFull.y < -0.99);
  assert.equal(backwardFull.sprint, false);
});

test('reportMatchPlay posts arena play event and fails silently on error', async () => {
  let calledUrl = '';
  let calledBody = '';
  const okFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    calledBody = String(init?.body || '');
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const ok = await reportMatchPlay(okFetch);
  assert.equal(ok, true);
  assert.equal(calledUrl, `${HUB_BASE_URL}/api/plays`);
  assert.deepEqual(JSON.parse(calledBody), { game: 'arena' });

  const failFetch = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  assert.equal(await reportMatchPlay(failFetch), false);
});

test('submitHubScore validates name, sends integer score, and fails silently', async () => {
  const emptyRes = await submitHubScore('   ', 300);
  assert.deepEqual(emptyRes, { ok: false, reason: 'empty_name' });

  let payload: Record<string, unknown> | null = null;
  const okFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    payload = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({ ok: true }), { status: 201 });
  }) as typeof fetch;

  const res = await submitHubScore('<b>Nabil</b>', 450.7, okFetch);
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(payload, { game: 'arena', name: 'bNabil/b', score: 450 });

  const errFetch = (async () => new Response('down', { status: 502 })) as typeof fetch;
  assert.deepEqual(await submitHubScore('Nabil', 100, errFetch), { ok: false, reason: 'failed' });
});
