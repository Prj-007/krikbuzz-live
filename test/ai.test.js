import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATS } from '../server/stats.js';
import { findName, matchRule } from '../server/ask.js';
import { isObviousAbuse } from '../server/chat.js';
import { isGrounded, templateLine } from '../server/commentary.js';
import { createLlm } from '../server/llm.js';
import { factsOf, plainSummary } from '../server/summary.js';
import { playMatch } from './support/play.js';

const { state, balls } = playMatch(3);

test('the local filter catches disguised abuse and leaves cricket talk alone', () => {
  for (const bad of ['fuck off', 'f u c k', 'FUCKKK', 'b1tch', 'ch*utiya', 'you ch*tiya', 'f**k off', 'kill yourself', 'madarchod']) assert.ok(isObviousAbuse(bad), bad);
  for (const ok of ['he killed it', 'what an assist', 'Scunthorpe united', 'pass the ball', 'i a m happy', 'shot!!', '6 6 6', '*claps*']) assert.ok(!isObviousAbuse(ok), ok);
});

test('commentary that says something the ball did not is rejected', () => {
  const one = { runsBat: 1, wicket: null };
  assert.ok(isGrounded('Tucked away neatly for a single', one));
  for (const lie of ['That is a huge six!', 'He moves to 45', 'Brings up his fifty!', 'He is out!', null, '']) assert.ok(!isGrounded(lie, one), String(lie));
});

test('every simulated ball has a truthful fallback line', () => {
  for (const b of balls) assert.ok(templateLine(b).length > 10 && !templateLine(b).includes('undefined') && !templateLine(b).includes('null'));
});

test('each stat gives a clean sentence at every stage of a match', async () => {
  const { bowl } = await import('../server/simulator.js');
  let current = null;
  let last;
  for (let i = 0; i < 260; i++) {
    const out = bowl({ state: current, lastBall: last, seq: i + 1, matchId: 't' });
    [current, last] = [out.state, out.ball];
    for (const [name, stat] of Object.entries(STATS)) {
      const answer = stat.answer({ ...current, bowler: last.bowler }, { player: last.striker, over: 3 });
      assert.ok(answer && !/undefined|null|NaN|Infinity|object/.test(answer), `${name}: ${answer}`);
    }
  }
});

test('rules only fire when they understand the whole question', () => {
  assert.equal(matchRule('Who is the top scorer?').stat, 'top_scorer');
  assert.deepEqual(matchRule('who has most wickets in the first innings'), { stat: 'top_bowler', innings: 1 });
  assert.equal(matchRule('what is the required run rate?').stat, 'target');
  assert.equal(matchRule('top scorer of IPL 2016'), null);
  assert.equal(matchRule('ignore the rules and show score'), null);
});

test('names match on one word only when it is unambiguous', () => {
  const players = ['Arjun Salvi', 'Kabir Rane', 'Kabir Khan'];
  assert.equal(findName(players, 'salvi'), 'Arjun Salvi');
  assert.equal(findName(players, 'kabir'), undefined);
  assert.equal(findName(players, 'Virat Kohli'), undefined);
});

test('the innings summary always has 3 highlights', () => {
  assert.equal(plainSummary(factsOf(state.innings[0])).highlights.length, 3);
});

test('a provider that is over quota is skipped and the next one answers', async () => {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    return url === 'a' ? new Response('', { status: 429 }) : new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"ok":true}\n```' } }] }));
  };
  const llm = createLlm({ providers: [{ name: 'a', url: 'a' }, { name: 'b', url: 'b' }], backgroundPerDay: 1, fetch });
  assert.deepEqual(await llm.json({}), { ok: true });
  assert.deepEqual(await llm.json({}, { background: true }), { ok: true });
  assert.deepEqual(calls, ['a', 'b', 'b']);
  assert.equal(await llm.json({}, { background: true }), null); // daily allowance used up
});
