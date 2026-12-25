import { randomUUID } from 'node:crypto';
import { bowl } from './simulator.js';
import { toMessage } from './hub.js';

const LEASE_MS = 6000;
const KEEP_CYCLES = 3; // finished runs of a looping match kept for replay
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Bowls a ball every few seconds for each running match.
 *
 * Every instance runs this loop, but only the one holding the match's lease bowls.
 * If it dies, the lease runs out and another instance carries on from the stored state.
 */
export function createRunner({ store, bus, config, afterBall }) {
  const me = randomUUID();
  let stopping = false;
  const loops = [];

  const newLease = () => ({ owner: me, until: Date.now() + LEASE_MS });

  async function takeLease(matchId) {
    const match = await store.matches.findOneAndUpdate(
      { _id: matchId, running: true, $or: [{ 'lease.owner': me }, { 'lease.until': { $lt: Date.now() } }] },
      { $set: { lease: newLease() } },
      { returnDocument: 'after' },
    );
    // A crash can happen after the match was updated but before the ball was stored.
    // The ball is also inside the match, so store and send it again; both are harmless twice.
    if (match?.lastBall) await storeAndSend(match.lastBall);
    return match;
  }

  async function storeAndSend(ball) {
    await store.balls.updateOne({ matchId: ball.matchId, seq: ball.seq }, { $setOnInsert: ball }, { upsert: true });
    await bus.publish(toMessage(ball));
  }

  /** Returns the updated match, or null if this instance no longer owns it. */
  async function bowlOne(match) {
    const { state, ball } = bowl({ state: match.state, lastBall: match.lastBall, seq: match.lastSeq + 1, matchId: match._id });
    const running = match.loop || state.status !== 'complete';
    const update = { state, lastBall: ball, lastSeq: ball.seq, running, lease: newLease() };
    // One atomic write moves the match forward. This is also the moment the over locks.
    const { matchedCount } = await store.matches.updateOne(
      { _id: match._id, lastSeq: match.lastSeq, running: true, 'lease.owner': me },
      { $set: update },
    );
    if (!matchedCount) return null;
    await storeAndSend(ball);

    // Slow work (AI, scoring) is started but not awaited: it can never hold up the next ball.
    afterBall(ball, state).catch((e) => console.error('after ball:', e.message));
    if (ball.start) {
      await store.balls.deleteMany({ matchId: match._id, cycle: { $lte: ball.cycle - KEEP_CYCLES } });
    }
    return running ? { ...match, ...update } : null;
  }

  async function loop(matchId) {
    let match = null;
    let nextAt = Date.now();
    while (!stopping) {
      try {
        if (match) match = await bowlOne(match);
        else match = await takeLease(matchId);
      } catch (error) {
        console.error(`runner ${matchId}:`, error.message);
        match = null; // reload from the database rather than guess
      }
      const now = Date.now();
      // Aim at a fixed rhythm, so database time does not add up into drift
      nextAt = match ? Math.max(nextAt + config.ballIntervalMs, now) : now + 1000;
      await sleep(nextAt - now);
    }
    await store.matches
      .updateOne({ _id: matchId, 'lease.owner': me }, { $set: { 'lease.until': 0 } })
      .catch((e) => console.error('release lease:', e.message));
  }

  return {
    async start() {
      const seeds = [
        { _id: 'demo', name: 'Krikbuzz Premier League', loop: true, running: true },
        { _id: 'exhibition', name: 'Exhibition match', loop: false, running: false },
      ];
      for (const { _id, ...rest } of seeds) {
        await store.matches.updateOne(
          { _id },
          { $setOnInsert: { ...rest, lastSeq: 0, state: null, lastBall: null, lease: { owner: null, until: 0 } } },
          { upsert: true },
        );
        loops.push(loop(_id));
      }
    },
    async stop() {
      stopping = true;
      await Promise.all(loops);
    },
  };
}
