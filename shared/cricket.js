// The scoring rules. Pure functions only: no database, no clock, no randomness.
// The server and the browser both import this file, so the scoreboard on a phone is
// computed by exactly the same code as the one in the database.

export const OVERS = 20;
export const BUCKETS = ['0-5', '6-10', '11+'];

export const formatOvers = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
export const runRate = (runs, legalBalls) =>
  legalBalls === 0 ? 0 : Math.round((runs * 6 * 100) / legalBalls) / 100;

export const bucketFor = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

/** 10 for the right bucket, 3 for the one next to it, 0 otherwise. */
export function pointsFor(predicted, actual) {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

function newInnings(battingTeam, bowlingTeam, target) {
  return {
    team: battingTeam.name,
    short: battingTeam.short,
    bowlingTeam: bowlingTeam.name,
    target, // runs needed to win, null in the first innings
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    batters: battingTeam.players.map((name) => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null })),
    bowlers: bowlingTeam.bowlers.map((name) => ({ name, legalBalls: 0, runs: 0, wickets: 0 })),
    striker: 0, // indexes into batters
    nonStriker: 1,
    nextBatter: 2,
    over: 0, // number of the over in progress, or the last one bowled; 0 before the first ball
    overComplete: true,
    overRuns: [], // runs per over, index 0 is over 1
    thisOver: [], // labels such as "4", "W", "1wd"
    fallOfWickets: [],
    closed: false,
  };
}

/** `start` is { teams: [battingFirst, battingSecond] }. */
export function newMatch(start, cycle, previousResult = null) {
  const [first, second] = start.teams;
  return {
    cycle, // which run of the match this is; the demo loops forever
    status: 'live',
    teams: start.teams,
    current: 0, // index into innings
    innings: [newInnings(first, second, null)],
    freeHit: false,
    result: null,
    previousResult,
  };
}

/** Runs of the ball that count against the bowler: byes and leg byes do not. */
const bowlerRuns = (ball) =>
  ball.runsBat + (ball.extraType === 'wide' || ball.extraType === 'noball' ? ball.extras : 0);

export function ballLabel(ball) {
  if (ball.wicket) return ball.runs ? `W${ball.runs}` : 'W';
  const suffix = { wide: 'wd', noball: 'nb', bye: 'b', legbye: 'lb' }[ball.extraType] ?? '';
  return `${ball.runs}${suffix}`;
}

/** Returns the state after `ball`. The state passed in is not modified. */
export function applyBall(state, ball) {
  const next = ball.start ? newMatch(ball.start, ball.cycle, state?.result ?? null) : structuredClone(state);
  const inn = next.innings[ball.innings - 1];
  const legal = ball.extraType !== 'wide' && ball.extraType !== 'noball';

  if (inn.overComplete) {
    inn.over += 1;
    inn.overComplete = false;
    inn.overRuns.push(0);
    inn.thisOver = [];
  }

  // Team total
  inn.runs += ball.runs;
  inn.overRuns[inn.over - 1] += ball.runs;
  if (ball.extraType) inn.extras[ball.extraType] += ball.extras;
  if (legal) inn.legalBalls += 1;
  inn.thisOver.push(ballLabel(ball));

  // Batter: a no-ball counts as faced, a wide does not
  const batter = inn.batters[inn.striker];
  batter.runs += ball.runsBat;
  if (ball.extraType !== 'wide') batter.balls += 1;
  if (ball.runsBat === 4) batter.fours += 1;
  if (ball.runsBat === 6) batter.sixes += 1;

  // Bowler
  const bowler = inn.bowlers.find((b) => b.name === ball.bowler);
  bowler.runs += bowlerRuns(ball);
  if (legal) bowler.legalBalls += 1;

  if (ball.wicket) {
    inn.wickets += 1;
    batter.out = ball.wicket.text;
    if (ball.wicket.kind !== 'run out') bowler.wickets += 1;
    inn.fallOfWickets.push({
      player: batter.name,
      wicket: inn.wickets,
      runs: inn.runs,
      overs: formatOvers(inn.legalBalls),
    });
    if (inn.wickets < 10) {
      inn.striker = inn.nextBatter;
      inn.nextBatter += 1;
    }
  }

  // Batters swap ends on odd runs actually run (the wide / no-ball penalty is not run)
  const ran = ball.runsBat + (ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.extras : 0);
  if (ran % 2 === 1) swapEnds(inn);

  // A no-ball gives a free hit; a wide keeps an existing free hit alive
  next.freeHit = ball.extraType === 'noball' || (next.freeHit && ball.extraType === 'wide');

  const overDone = legal && inn.legalBalls % 6 === 0;
  if (overDone) swapEnds(inn);

  const chased = inn.target !== null && inn.runs >= inn.target;
  if (inn.wickets === 10 || inn.legalBalls === OVERS * 6 || chased) {
    inn.closed = true;
    next.freeHit = false;
    if (next.current === 0) {
      next.innings.push(newInnings(next.teams[1], next.teams[0], inn.runs + 1));
      next.current = 1;
    } else {
      next.status = 'complete';
      next.result = resultOf(next);
    }
  }
  inn.overComplete = overDone || inn.closed;
  return next;
}

function swapEnds(inn) {
  [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
}

function resultOf(state) {
  const [a, b] = state.innings;
  if (b.runs > a.runs) return `${b.team} won by ${plural(10 - b.wickets, 'wicket')}`;
  if (a.runs > b.runs) return `${a.team} won by ${plural(a.runs - b.runs, 'run')}`;
  return 'Match tied';
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Small score object that travels with every ball. */
export function scoreOf(inn) {
  return {
    team: inn.short,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: formatOvers(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    target: inn.target,
  };
}

/** The next over that has not started: the one fans can predict. */
export function nextOver(state) {
  if (state.status === 'complete') return { cycle: state.cycle + 1, innings: 1, over: 1 };
  const inn = state.innings[state.current];
  if (inn.over < OVERS) return { cycle: state.cycle, innings: state.current + 1, over: inn.over + 1 };
  return state.current === 0
    ? { cycle: state.cycle, innings: 2, over: 1 }
    : { cycle: state.cycle + 1, innings: 1, over: 1 };
}

/**
 * Finds which run of the match a prediction is for, or null if that over has started.
 * Any over that is still to come is accepted, not only the very next one.
 */
export function openCycleFor(state, innings, over) {
  const next = nextOver(state);
  if (next.innings === innings && next.over === over) return next.cycle;
  if (state.status === 'complete') return null;
  const currentInnings = state.current + 1;
  const stillToCome =
    innings > currentInnings || (innings === currentInnings && over > state.innings[state.current].over);
  return stillToCome ? state.cycle : null;
}
