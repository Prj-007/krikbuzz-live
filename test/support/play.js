import { bowl } from '../../server/simulator.js';

// Small seeded generator so a failing match can be replayed
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function playMatch(seed) {
  const random = seeded(seed);
  const balls = [];
  let state = null;
  do {
    const out = bowl({ state, lastBall: balls.at(-1), seq: balls.length + 1, matchId: 't', random, now: 0 });
    state = out.state;
    balls.push(out.ball);
  } while (state.status !== 'complete');
  return { state, balls };
}
