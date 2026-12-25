import { MongoClient } from 'mongodb';

export async function connect(uri) {
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 }).connect();
  const db = client.db();
  const collections = {
    users: db.collection('users'),
    matches: db.collection('matches'),
    balls: db.collection('balls'),
    predictions: db.collection('predictions'),
    chat: db.collection('chat'),
    phrases: db.collection('phrases'),
    summaries: db.collection('summaries'),
  };
  // The unique indexes are what make "no duplicate seq" and "one prediction per
  // fan per over" true even when two requests arrive at the same moment.
  await Promise.all([
    collections.users.createIndex({ email: 1 }, { unique: true }),
    collections.balls.createIndex({ matchId: 1, seq: 1 }, { unique: true }),
    collections.balls.createIndex({ matchId: 1, cycle: 1, innings: 1, over: 1 }),
    collections.predictions.createIndex({ matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 }, { unique: true }),
    collections.predictions.createIndex({ matchId: 1, points: 1 }),
    collections.chat.createIndex({ matchId: 1, at: -1 }),
    collections.phrases.createIndex({ signature: 1 }),
    collections.summaries.createIndex({ matchId: 1, cycle: 1, innings: 1 }, { unique: true }),
  ]);
  return { ...collections, db, close: () => client.close() };
}

export const isDuplicate = (error) => error?.code === 11000;
