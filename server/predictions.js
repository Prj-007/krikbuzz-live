import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { BUCKETS, OVERS, bucketFor, openCycleFor, pointsFor } from '../shared/cricket.js';
import { isDuplicate } from './db.js';
import { ApiError } from './errors.js';

export const predictionBody = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(OVERS),
  bucket: z.enum(BUCKETS),
});

export function createPredictions({ store, bus }) {
  const openCycle = async (matchId, innings, over) => {
    const { state } = await store.matches.findOne({ _id: matchId }, { projection: { state: 1 } });
    if (!state) return innings === 1 && over === 1 ? 1 : null; // not started yet
    return openCycleFor(state, innings, over);
  };
  const locked = () => new ApiError(409, 'over_locked', 'That over has already started. Predict the next one.');

  async function leaderboard(matchId) {
    return store.predictions
      .aggregate([
        { $match: { matchId } },
        {
          $group: {
            _id: '$userId',
            name: { $last: '$name' },
            points: { $sum: { $ifNull: ['$points', 0] } },
            correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
            predictions: { $sum: 1 },
          },
        },
        { $sort: { points: -1, correct: -1, predictions: 1, _id: 1 } },
        { $limit: 50 },
        { $project: { _id: 0, userId: { $toString: '$_id' }, name: 1, points: 1, correct: 1, predictions: 1 } },
      ])
      .toArray();
  }

  return {
    leaderboard,

    async predict(user, matchId, { innings, over, bucket }) {
      const cycle = await openCycle(matchId, innings, over);
      if (cycle === null) throw locked();
      const prediction = {
        _id: new ObjectId(),
        matchId, cycle, innings, over, bucket,
        userId: user._id,
        name: user.name,
        points: null, // filled in when the over ends
        actualRuns: null,
        createdAt: new Date(),
      };
      try {
        await store.predictions.insertOne(prediction);
      } catch (error) {
        if (isDuplicate(error)) throw new ApiError(409, 'already_predicted', 'You have already predicted this over.');
        throw error;
      }
      // The first ball may have been bowled between the check and the insert, so check again.
      if ((await openCycle(matchId, innings, over)) !== cycle) {
        await store.predictions.deleteOne({ _id: prediction._id });
        throw locked();
      }
      return view(prediction);
    },

    async mine(user, matchId) {
      const list = await store.predictions.find({ matchId, userId: user._id }).sort({ createdAt: -1 }).limit(20).toArray();
      return list.map(view);
    },

    /**
     * Scores every prediction whose over has finished. Safe to run twice: it only touches
     * predictions without points. It looks for all of them, so a crash is repaired next time.
     */
    async settle(matchId, state) {
      const waiting = await store.predictions
        .aggregate([
          { $match: { matchId, points: null } },
          { $group: { _id: { cycle: '$cycle', innings: '$innings', over: '$over' } } },
        ])
        .toArray();
      let changed = false;
      for (const { _id: over } of waiting) {
        const balls = await store.balls.find({ matchId, ...over }, { projection: { runs: 1, overEnd: 1 } }).toArray();
        const unsettled = { matchId, ...over, points: null };
        if (balls.some((b) => b.overEnd)) {
          const actualRuns = balls.reduce((sum, b) => sum + b.runs, 0);
          for (const bucket of BUCKETS) {
            const points = pointsFor(bucket, bucketFor(actualRuns));
            await store.predictions.updateMany({ ...unsettled, bucket }, { $set: { points, actualRuns } });
          }
          changed = true;
        } else if (over.cycle < state.cycle || (over.cycle === state.cycle && state.innings[over.innings - 1]?.closed)) {
          // The innings ended early, so this over was never bowled
          await store.predictions.updateMany(unsettled, { $set: { points: 0 } });
          changed = true;
        }
      }
      if (changed) await bus.publish({ type: 'leaderboard', matchId, leaderboard: await leaderboard(matchId) });
    },
  };
}

const view = ({ _id, cycle, innings, over, bucket, points, actualRuns }) => ({
  id: String(_id), cycle, innings, over, bucket, points, actualRuns,
});
