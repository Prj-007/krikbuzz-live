import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall, bucketFor, formatOvers, newMatch, nextOver, openCycleFor, pointsFor, runRate } from '../shared/cricket.js';
import { TEAMS } from '../server/teams.js';

const start = { teams: [TEAMS[0], TEAMS[1]] };
const bowler = TEAMS[1].bowlers[0];
const delivery = (over = {}) => {
  const b = { cycle: 1, innings: 1, bowler, runsBat: 0, extras: 0, extraType: null, wicket: null, ...over };
  return { ...b, runs: b.runsBat + b.extras };
};
const play = (...balls) => balls.reduce((s, b) => applyBall(s, delivery(b)), newMatch(start, 1));

test('overs count legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  const inn = play({ extraType: 'wide', extras: 1 }, { extraType: 'noball', extras: 1 }, {}).innings[0];
  assert.equal(inn.legalBalls, 1);
  assert.equal(inn.runs, 2);
});

test('run rate is per six legal balls', () => {
  assert.equal(runRate(0, 0), 0);
  assert.equal(runRate(10, 7), 8.57);
});

test('byes are not charged to the bowler, wides are, and a wide is not a ball faced', () => {
  const inn = play({ extraType: 'bye', extras: 1 }, { extraType: 'wide', extras: 1 }).innings[0];
  assert.equal(inn.bowlers[0].runs, 1);
  assert.deepEqual(inn.batters.slice(0, 2).map((b) => b.balls), [1, 0]);
});

test('strike rotates on odd runs and at the end of the over', () => {
  assert.equal(play({ runsBat: 1 }).innings[0].striker, 1);
  assert.equal(play({ runsBat: 2 }).innings[0].striker, 0);
  assert.equal(play({}, {}, {}, {}, {}, {}).innings[0].striker, 1);
});

test('a run out is not credited to the bowler', () => {
  const inn = play({ wicket: { kind: 'run out', text: 'run out' } }, { wicket: { kind: 'bowled', text: 'b' } }).innings[0];
  assert.equal(inn.wickets, 2);
  assert.equal(inn.bowlers[0].wickets, 1);
});

test('a no-ball gives a free hit that survives a wide', () => {
  assert.equal(play({ extraType: 'noball', extras: 1 }).freeHit, true);
  assert.equal(play({ extraType: 'noball', extras: 1 }, { extraType: 'wide', extras: 1 }).freeHit, true);
  assert.equal(play({ extraType: 'noball', extras: 1 }, {}).freeHit, false);
});

test('buckets and points', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 36].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  assert.equal(pointsFor('6-10', '6-10'), 10);
  assert.equal(pointsFor('0-5', '6-10'), 3);
  assert.equal(pointsFor('0-5', '11+'), 0);
});

test('an over is locked from its first ball, even if that ball is a wide', () => {
  const fresh = newMatch(start, 1);
  assert.equal(openCycleFor(fresh, 1, 1), 1);
  const started = play({ extraType: 'wide', extras: 1 });
  assert.equal(openCycleFor(started, 1, 1), null);
  assert.equal(openCycleFor(started, 1, 2), 1);
  assert.deepEqual(nextOver(started), { cycle: 1, innings: 1, over: 2 });
});
