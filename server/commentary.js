import { numbersAreFrom } from './llm.js';

const BATCH = 6;
const MAX_WAIT_MS = 6000;
const LINES_PER_SITUATION = 4;

const SYSTEM = `You write live cricket commentary. The user message is JSON: a list of balls.
Return JSON {"lines":[{"seq":<seq>,"text":"<one line>"}]} with one line for every ball.
Rules: at most 18 words. Use only facts in that ball. Refer to players only by the names given.
Never mention the score, the over, milestones, history, the crowd, the weather or the match situation.
Do not use digits. Be lively and vary the wording.`;

/** What happened, without who did it. Balls with the same signature can share a line. */
export const signatureOf = (b) =>
  b.wicket ? `wicket:${b.wicket.kind}` : `${b.extraType ?? 'runs'}:${b.runsBat}:${b.shot ?? '-'}`;

const factsOf = (b) => ({
  seq: b.seq,
  batter: b.striker,
  bowler: b.bowler,
  runsOffBat: b.runsBat,
  ...(b.extraType && { extra: b.extraType }),
  ...(b.shot && { shot: b.shot }),
  ...(b.wicket && { out: b.wicket.kind, ...(b.wicket.fielder && { fielder: b.wicket.fielder }) }),
});

/** Plain line used when the AI is slow, over quota or wrong. Always true. */
export function templateLine(b) {
  if (b.wicket) return `OUT! ${b.striker} ${b.wicket.text}.`;
  if (b.extraType === 'wide') return `${b.bowler} strays, and that is called wide.`;
  if (b.extraType === 'noball') return `No-ball from ${b.bowler}. Free hit to follow.`;
  if (b.extraType) return `${b.striker} misses, but they steal a ${b.extraType === 'bye' ? 'bye' : 'leg bye'}.`;
  if (b.runsBat === 0) return `${b.bowler} to ${b.striker}, no run.`;
  if (b.runsBat === 4) return `FOUR! ${b.striker} finds the rope with the ${b.shot}.`;
  if (b.runsBat === 6) return `SIX! ${b.striker} clears the boundary with the ${b.shot}.`;
  return `${b.striker} plays the ${b.shot} off ${b.bowler} for ${b.runsBat}.`;
}

const names = (b) => [['{batter}', b.striker], ['{bowler}', b.bowler], ['{fielder}', b.wicket?.fielder]].filter(([, n]) => n);
const toPattern = (text, b) => names(b).reduce((t, [slot, name]) => t.replaceAll(name, slot), text);
const fromPattern = (pattern, b) => names(b).reduce((t, [slot, name]) => t.replaceAll(slot, name), pattern);

/** Rejects a line that claims something the ball data does not say. */
export function isGrounded(text, b) {
  if (typeof text !== 'string' || text.length < 8 || text.length > 160 || /[{}<>]/.test(text)) return false;
  if (!numbersAreFrom(text, [])) return false;
  const says = (re) => re.test(text);
  if (says(/\b(fifty|half-century|century|hundred|hat-?trick|milestone|maiden)\b/i)) return false;
  if (says(/\b(six|sixer|maximum)\b/i) && b.runsBat !== 6) return false;
  if (says(/\bfour\b/i) && b.runsBat !== 4) return false;
  if (says(/\b(out|gone|wicket|dismissed)\b[!.]/i) && !b.wicket) return false;
  return true;
}

export function createCommentary({ store, bus, llm }) {
  let queue = [];
  let timer = null;

  async function publish(ball, text, source) {
    await store.balls.updateOne({ matchId: ball.matchId, seq: ball.seq }, { $set: { commentary: text, commentarySource: source } });
    await bus.publish({ type: 'commentary', matchId: ball.matchId, seq: ball.seq, text, source });
  }

  /** An AI line written earlier for the same situation, with today's names put in. */
  async function fromPhrasebook(ball, minimum) {
    const phrases = await store.phrases.find({ signature: signatureOf(ball) }).toArray();
    if (phrases.length < minimum) return null;
    return fromPattern(phrases[Math.floor(Math.random() * phrases.length)].pattern, ball);
  }

  async function flush() {
    clearTimeout(timer);
    timer = null;
    const balls = queue;
    queue = [];
    const reply = await llm.json(
      { system: SYSTEM, data: { balls: balls.map(factsOf) }, maxTokens: 1500 },
      { timeoutMs: 8000, background: true },
    );
    const lines = new Map((Array.isArray(reply?.lines) ? reply.lines : []).map((l) => [l?.seq, l?.text]));
    for (const ball of balls) {
      const text = lines.get(ball.seq);
      if (isGrounded(text, ball)) {
        await store.phrases.insertOne({ signature: signatureOf(ball), pattern: toPattern(text, ball) });
        await publish(ball, text, 'ai');
      } else {
        const known = await fromPhrasebook(ball, 1);
        await publish(ball, known ?? templateLine(ball), known ? 'ai' : 'template');
      }
    }
  }

  /**
   * Called after the ball has already been sent to fans.
   * A free AI plan cannot serve 34,000 balls a day, so the AI writes a few lines for each
   * situation (about 60 exist) and those are reused with the right names.
   */
  async function onBall(ball) {
    const known = await fromPhrasebook(ball, LINES_PER_SITUATION);
    if (known) return publish(ball, known, 'ai');
    if (!llm.enabled) return publish(ball, templateLine(ball), 'template');
    queue.push(ball);
    if (queue.length >= BATCH) return flush();
    timer ??= setTimeout(() => flush().catch((e) => console.error('commentary:', e.message)), MAX_WAIT_MS);
  }

  return { onBall, stop: () => clearTimeout(timer) };
}
