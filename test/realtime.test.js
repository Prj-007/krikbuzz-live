import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall } from '../shared/cricket.js';
import { app, assertNoGaps, call, listen, until } from './support/server.js';

test('GET balls returns every ball after since, and they rebuild the stored scorecard', async () => {
  const { balls } = (await call('GET', '/api/matches/demo/balls?since=0')).body;
  assert.equal(balls[0].seq, 1);
  assertNoGaps(balls);
  const { state, lastSeq } = await app.store.matches.findOne({ _id: 'demo' });
  const all = (await call('GET', '/api/matches/demo/balls?since=0')).body.balls.filter((b) => b.seq <= lastSeq);
  assert.deepEqual(all.reduce(applyBall, null), state);
  assert.equal((await call('GET', '/api/matches/demo/balls?since=2')).body.balls[0].seq, 3);
  assert.equal((await call('GET', '/api/matches/nope/balls')).status, 404);
});

test('50 fans get every ball, in order, within a second', async () => {
  const fans = Array.from({ length: 50 }, () => listen());
  await until(() => fans.every((f) => f.balls().length >= 10));
  for (const f of fans) {
    assertNoGaps(f.balls());
    assert.ok(f.balls().every((b) => b.receivedAt - b.at < 1000));
    f.ws.close();
  }
});

test('a fan who reconnects gets the missed balls first, once each, then live ones', async () => {
  const first = listen();
  await until(() => first.balls().length >= 2);
  first.ws.close();
  const last = first.balls().at(-1).seq;
  await until(async () => (await call('GET', '/api/matches/demo')).body.match.lastSeq > last + 5);
  // Many at once, so some land exactly while a ball is being bowled
  const again = Array.from({ length: 20 }, () => listen(last));
  await until(() => again.every((f) => f.balls().length >= 15));
  for (const f of again) {
    assert.equal(f.balls()[0].seq, last + 1);
    assertNoGaps(f.balls());
    f.ws.close();
  }
});
