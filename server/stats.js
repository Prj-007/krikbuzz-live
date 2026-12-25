// Every fact "Ask the match" can state. Each function reads the stored scorecard and
// writes the sentence itself, so a number in an answer always comes from the database.
import { formatOvers, runRate } from '../shared/cricket.js';

const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const live = (state) => state.innings[state.current];
const chosen = (state, { innings }) => (innings ? state.innings[innings - 1] : live(state));
const started = (inn) => inn && inn.over > 0;
const NOT_STARTED = 'That innings has not started yet.';
const scoreLine = (inn) => `${inn.team} ${inn.runs}/${inn.wickets} in ${formatOvers(inn.legalBalls)} overs`;

function allBatters(state, { innings, team }) {
  return state.innings
    .filter((inn, i) => (!innings || i === innings - 1) && (!team || inn.team === team))
    .flatMap((inn) => inn.batters.map((b) => ({ ...b, team: inn.team })));
}
function allBowlers(state, { innings, team }) {
  return state.innings
    .filter((inn, i) => (!innings || i === innings - 1) && (!team || inn.bowlingTeam === team))
    .flatMap((inn) => inn.bowlers.map((b) => ({ ...b, team: inn.bowlingTeam })));
}
const leaders = (list, key) => {
  const best = Math.max(0, ...list.map((x) => x[key]));
  return best ? list.filter((x) => x[key] === best) : [];
};
const joined = (list) => list.join(' and ');

function mostBoundaries(key, word) {
  return (state, args) => {
    const list = allBatters(state, args);
    const total = list.reduce((n, b) => n + b[key], 0);
    if (args.player) {
      const b = list.find((x) => x.name === args.player);
      return `${args.player} has hit ${s(b?.[key] ?? 0, word)}.`.replace('sixs', 'sixes');
    }
    const top = leaders(list, key);
    const lead = top.length ? ` Most by ${joined(top.map((b) => b.name))} with ${top[0][key]}.` : '';
    return `${s(total, word)} so far${args.team ? ` by ${args.team}` : ' in this match'}.${lead}`.replace('sixs', 'sixes');
  };
}

export const STATS = {
  score: {
    about: 'current score, total, wickets fallen, overs bowled',
    answer: (state, args) => (started(chosen(state, args)) ? `${scoreLine(chosen(state, args))}.` : NOT_STARTED),
  },
  top_scorer: {
    about: 'who has the most runs, optionally in one innings or for one team',
    answer(state, args) {
      const top = leaders(allBatters(state, args), 'runs');
      if (!top.length) return 'Nobody has scored a run yet.';
      return top.length === 1
        ? `${top[0].name} (${top[0].team}) is the top scorer with ${s(top[0].runs, 'run')} off ${s(top[0].balls, 'ball')}.`
        : `${joined(top.map((b) => b.name))} are level as top scorers with ${s(top[0].runs, 'run')} each.`;
    },
  },
  top_bowler: {
    about: 'who has the most wickets / best bowler, optionally in one innings or for one team',
    answer(state, args) {
      const best = leaders(allBowlers(state, args), 'wickets');
      if (!best.length) return 'No bowler has taken a wicket yet.';
      const top = best.sort((a, b) => a.runs - b.runs)[0]; // fewer runs wins a tie, as in cricket
      return `${top.name} (${top.team}) has the best figures: ${top.wickets}/${top.runs} in ${formatOvers(top.legalBalls)} overs.`;
    },
  },
  player: {
    about: 'one player\'s runs, balls, strike rate, wickets or how they got out (needs player)',
    answer(state, { player }) {
      if (!player) return null;
      const parts = [];
      for (const inn of state.innings) {
        const b = inn.batters.find((x) => x.name === player);
        if (b) {
          const batted = b.balls > 0 || b.out || (started(inn) && !inn.closed && [inn.striker, inn.nonStriker].some((i) => inn.batters[i] === b));
          parts.push(
            batted
              ? `${player} has ${s(b.runs, 'run')} off ${s(b.balls, 'ball')} (4s: ${b.fours}, 6s: ${b.sixes})${b.out ? `, out ${b.out}` : ', not out'}.`
              : `${player} has not batted yet.`,
          );
        }
        const w = inn.bowlers.find((x) => x.name === player);
        if (w && w.legalBalls + w.runs > 0) parts.push(`${player} has bowled ${formatOvers(w.legalBalls)} overs for ${s(w.runs, 'run')} and ${s(w.wickets, 'wicket')}.`);
      }
      return parts.join(' ') || null;
    },
  },
  at_the_crease: {
    about: 'who is batting now, who is on strike, who is bowling',
    answer(state) {
      if (state.status === 'complete') return `The match is over. ${state.result}.`;
      const inn = live(state);
      const bat = (i) => `${inn.batters[i].name} (${inn.batters[i].runs} off ${inn.batters[i].balls})`;
      return `${bat(inn.striker)} is on strike with ${bat(inn.nonStriker)} at the other end.${state.bowler ? ` ${state.bowler} bowled the last ball.` : ''}`;
    },
  },
  run_rate: {
    about: 'current run rate',
    answer: (state, args) => {
      const inn = chosen(state, args);
      return started(inn) ? `${inn.team} are scoring at ${runRate(inn.runs, inn.legalBalls)} runs an over.` : NOT_STARTED;
    },
  },
  target: {
    about: 'target, runs needed, balls left, required run rate',
    answer(state) {
      const inn = live(state);
      if (inn.target === null) return 'The first innings is still on, so there is no target yet.';
      if (state.status === 'complete') return `The target was ${inn.target}. ${state.result}.`;
      const need = inn.target - inn.runs;
      const balls = 120 - inn.legalBalls;
      return `${inn.team} need ${s(need, 'run')} from ${s(balls, 'ball')} to reach ${inn.target}. Required rate: ${runRate(need, balls)}.`;
    },
  },
  last_wicket: {
    about: 'the most recent wicket',
    answer(state, args) {
      const inn = chosen(state, args);
      const fall = inn?.fallOfWickets.at(-1);
      if (!fall) return 'No wicket has fallen in this innings yet.';
      const b = inn.batters.find((x) => x.name === fall.player);
      return `${fall.player} ${b.out}, for ${b.runs}. ${inn.short} were ${fall.runs}/${fall.wicket} at ${fall.overs} overs.`;
    },
  },
  fours: { about: 'number of fours, or who hit most fours', answer: mostBoundaries('fours', 'four') },
  sixes: { about: 'number of sixes, or who hit most sixes', answer: mostBoundaries('sixes', 'six') },
  extras: {
    about: 'extras: wides, no-balls, byes, leg byes',
    answer(state, args) {
      const inn = chosen(state, args);
      if (!inn) return NOT_STARTED;
      const e = inn.extras;
      return `${inn.team} have ${e.wide + e.noball + e.bye + e.legbye} extras: ${e.wide} wide, ${e.noball} no-ball, ${e.bye} bye, ${e.legbye} leg bye.`;
    },
  },
  over_runs: {
    about: 'runs in one numbered over (needs over)',
    answer(state, args) {
      const inn = chosen(state, args);
      if (!args.over) return null;
      const runs = inn?.overRuns[args.over - 1];
      return runs === undefined ? `Over ${args.over} has not been bowled in this innings.` : `Over ${args.over} of the ${inn.team} innings: ${s(runs, 'run')}.`;
    },
  },
  best_over: {
    about: 'the over with the most runs',
    answer(state, args) {
      const inn = chosen(state, args);
      if (!started(inn)) return NOT_STARTED;
      const most = Math.max(...inn.overRuns);
      return `Over ${inn.overRuns.indexOf(most) + 1} was the biggest of the ${inn.team} innings, with ${s(most, 'run')}.`;
    },
  },
  result: {
    about: 'who won, whether the match is finished',
    answer: (state) => (state.status === 'complete' ? `${state.result}.` : `The match is still on: ${scoreLine(live(state))}.`),
  },
};
