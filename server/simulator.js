// Decides what happens on the next ball. It only proposes the event;
// shared/cricket.js decides what that event does to the score.
import { applyBall, newMatch, scoreOf } from '../shared/cricket.js';
import { TEAMS } from './teams.js';

const SHOTS = ['drive', 'pull', 'cut', 'flick', 'sweep', 'loft'];
const MAX_OVERS_PER_BOWLER = 4;

// Relative chances. The tail (numbers 8 to 11) gets out more and scores less.
const TOP_ORDER = { 0: 31, 1: 36, 2: 8, 3: 1, 4: 12, 6: 6, wicket: 4.5, wide: 3, noball: 0.8, bye: 0.7, legbye: 1.2 };
const TAIL = { ...TOP_ORDER, 0: 42, 4: 7, 6: 3, wicket: 11 };
const WICKETS = { caught: 58, bowled: 20, lbw: 12, 'run out': 7, stumped: 3 };

function pickWeighted(weights, random) {
  const entries = Object.entries(weights);
  let roll = random() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) if ((roll -= w) < 0) return key;
  return entries.at(-1)[0];
}
const pick = (list, random) => list[Math.floor(random() * list.length)];

/** Whoever has most overs left, but never the same bowler twice in a row. */
export function chooseBowler(inn, lastBowler, random) {
  const oversLeft = (b) => MAX_OVERS_PER_BOWLER - b.legalBalls / 6;
  const options = inn.bowlers.filter((b) => b.name !== lastBowler && oversLeft(b) > 0);
  const most = Math.max(...options.map(oversLeft));
  return pick(options.filter((b) => oversLeft(b) === most), random).name;
}

function wicketEvent(inn, bowler, freeHit, random) {
  const kind = freeHit ? 'run out' : pickWeighted(WICKETS, random);
  const fielder = pick(inn.fielders.filter((f) => f !== bowler), random);
  const text = {
    caught: `c ${fielder} b ${bowler}`,
    bowled: `b ${bowler}`,
    lbw: `lbw b ${bowler}`,
    'run out': `run out (${fielder})`,
    stumped: `st ${fielder} b ${bowler}`,
  }[kind];
  return { kind, player: inn.batters[inn.striker].name, fielder: /caught|run out|stumped/.test(kind) ? fielder : null, text };
}

/**
 * Bowls one ball. Returns the new state and the ball to store and broadcast.
 * `state` is null for a match that has never started.
 */
export function bowl({ state, lastBall, seq, matchId, random = Math.random, now = Date.now() }) {
  const startsMatch = !state || state.status === 'complete';
  let start;
  let before = state;
  if (startsMatch) {
    const first = pick(TEAMS, random);
    const second = pick(TEAMS.filter((t) => t !== first), random);
    start = { teams: [first, second] };
    before = newMatch(start, (state?.cycle ?? 0) + 1);
  }

  const inn = before.innings[before.current];
  const fieldingSide = before.teams[1 - before.current];
  const newOver = inn.overComplete;
  const sameInnings = !startsMatch && lastBall?.innings === before.current + 1;
  const bowler = newOver ? chooseBowler(inn, sameInnings ? lastBall.bowler : null, random) : lastBall.bowler;

  const outcome = pickWeighted(inn.striker >= 7 ? TAIL : TOP_ORDER, random);
  let runsBat = 0;
  let extras = 0;
  let extraType = null;
  let wicket = null;
  if (outcome === 'wicket') {
    wicket = wicketEvent({ ...inn, fielders: fieldingSide.players }, bowler, before.freeHit, random);
  } else if (outcome === 'wide' || outcome === 'bye' || outcome === 'legbye') {
    extraType = outcome;
    extras = 1;
  } else if (outcome === 'noball') {
    extraType = 'noball';
    extras = 1;
    runsBat = pick([0, 0, 1, 4], random);
  } else {
    runsBat = Number(outcome);
  }

  const legal = extraType !== 'wide' && extraType !== 'noball';
  const ball = {
    matchId,
    seq,
    cycle: before.cycle,
    innings: before.current + 1,
    over: newOver ? inn.over + 1 : inn.over, // 1 to 20
    ball: `${Math.floor(inn.legalBalls / 6)}.${(inn.legalBalls % 6) + 1}`, // as printed on a scorecard
    legal,
    striker: inn.batters[inn.striker].name,
    nonStriker: inn.batters[inn.nonStriker].name,
    bowler,
    runs: runsBat + extras,
    runsBat,
    extras,
    extraType,
    wicket,
    shot: runsBat > 0 ? pick(SHOTS, random) : null,
    freeHit: before.freeHit,
    ...(start && { start }),
  };

  const after = applyBall(state, ball);
  const innAfter = after.innings[ball.innings - 1];
  ball.score = scoreOf(innAfter);
  ball.overEnd = innAfter.overComplete;
  ball.inningsEnd = innAfter.closed;
  ball.result = after.result;
  ball.at = now;
  return { state: after, ball };
}
