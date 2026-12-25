import { formatOvers, runRate } from '../shared/cricket.js';
import { numbersAreFrom } from './llm.js';

const SYSTEM = `You summarise one finished cricket innings from JSON facts.
Return JSON {"summary":"<one or two sentences>","highlights":["...","...","..."]} with exactly 3 highlights, each under 20 words.
Use only the facts given. Copy numbers exactly, in digits. Do not calculate new numbers, and do not mention records, crowd, weather or future events.`;

export function factsOf(inn) {
  const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bestOver = Math.max(...inn.overRuns);
  return {
    team: inn.team,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: formatOvers(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    target: inn.target,
    topBatter: { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls, fours: topBatter.fours, sixes: topBatter.sixes },
    topBowler: { name: topBowler.name, wickets: topBowler.wickets, runs: topBowler.runs },
    biggestOver: { over: inn.overRuns.indexOf(bestOver) + 1, runs: bestOver },
  };
}

export function plainSummary(f) {
  return {
    summary: `${f.team} finished on ${f.runs}/${f.wickets} in ${f.overs} overs, at ${f.runRate} an over.`,
    highlights: [
      `${f.topBatter.name} top-scored with ${f.topBatter.runs} off ${f.topBatter.balls}.`,
      `${f.topBowler.name} led the bowling with ${f.topBowler.wickets}/${f.topBowler.runs}.`,
      `Over ${f.biggestOver.over} was the biggest, going for ${f.biggestOver.runs}.`,
    ],
  };
}

const numbersIn = (value) =>
  value === null ? [] : typeof value === 'object' ? Object.values(value).flatMap(numbersIn) : (String(value).match(/\d+(\.\d+)?/g) ?? []);

function isGrounded(reply, facts) {
  const lines = [reply?.summary, ...(Array.isArray(reply?.highlights) ? reply.highlights : [])];
  return (
    lines.length === 4 &&
    lines.every((l) => typeof l === 'string' && l.length > 0 && l.length < 300) &&
    numbersAreFrom(lines.join(' '), numbersIn(facts))
  );
}

export function createSummaries({ store, bus, llm }) {
  return {
    async onInningsEnd(ball, state) {
      const facts = factsOf(state.innings[ball.innings - 1]);
      const reply = await llm.json({ system: SYSTEM, data: facts, maxTokens: 1200 }, { timeoutMs: 10_000, background: true });
      const ai = isGrounded(reply, facts);
      const { summary, highlights } = ai ? reply : plainSummary(facts);
      const key = { matchId: ball.matchId, cycle: ball.cycle, innings: ball.innings };
      const doc = { ...key, team: facts.team, summary, highlights, source: ai ? 'ai' : 'template' };
      await store.summaries.updateOne(key, { $set: doc }, { upsert: true });
      await bus.publish({ type: 'summary', ...doc });
    },
    latest: (matchId) =>
      store.summaries.find({ matchId }, { projection: { _id: 0 } }).sort({ cycle: -1, innings: -1 }).limit(2).toArray(),
  };
}
