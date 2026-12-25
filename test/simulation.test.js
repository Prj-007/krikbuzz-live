import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBall } from '../shared/cricket.js';
import { playMatch } from './support/play.js';

test('300 simulated matches obey the laws and add up', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { state, balls } = playMatch(seed);
    state.innings.forEach((inn, i) => {
      const mine = balls.filter((b) => b.innings === i + 1);
      const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
      const extras = Object.values(inn.extras).reduce((a, b) => a + b, 0);
      assert.equal(inn.runs, sum(mine, (b) => b.runs), `seed ${seed} total`);
      assert.equal(inn.runs, sum(inn.batters, (b) => b.runs) + extras, `seed ${seed} batters + extras`);
      assert.equal(inn.runs, sum(inn.overRuns, (r) => r), `seed ${seed} overs`);
      assert.equal(inn.runs - inn.extras.bye - inn.extras.legbye, sum(inn.bowlers, (b) => b.runs), `seed ${seed} bowlers`);
      assert.equal(inn.legalBalls, mine.filter((b) => b.legal).length);
      assert.equal(inn.wickets, inn.batters.filter((b) => b.out).length);
      assert.ok(inn.closed && inn.legalBalls <= 120 && inn.wickets <= 10);
      assert.ok(inn.bowlers.every((b) => b.legalBalls <= 24), `seed ${seed} bowler limit`);
      const overBowlers = [...new Map(mine.map((b) => [b.over, b.bowler])).values()];
      assert.ok(overBowlers.every((b, k) => b !== overBowlers[k - 1]), `seed ${seed} consecutive overs`);
      assert.ok(mine.every((b) => !b.freeHit || !b.wicket || b.wicket.kind === 'run out'));
    });
  }
});

test('replaying the stored balls rebuilds the exact same scorecard', () => {
  const { state, balls } = playMatch(7);
  assert.deepEqual(JSON.parse(JSON.stringify(balls)).reduce(applyBall, null), JSON.parse(JSON.stringify(state)));
});
