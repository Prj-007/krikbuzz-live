// Two server instances sharing one database and one Redis channel.
// TEST_REDIS uses a real Redis (CI does); without it an in-memory stand-in is used.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';

const channel = new EventEmitter();
class FakeRedis extends EventEmitter {
  async publish(_channel, text) { channel.emit('message', text); }
  async subscribe(name) { channel.on('message', (this.listener = (text) => this.emit('message', name, text))); }
  disconnect() { if (this.listener) channel.off('message', this.listener); }
}

const config = {
  mongoUri: `${process.env.TEST_MONGO ?? 'mongodb://127.0.0.1:27017'}/krikbuzz_scale_${process.pid}`,
  redisUrl: process.env.TEST_REDIS ?? 'fake',
  jwtSecret: 'test',
  ballIntervalMs: 200,
  llmBackgroundPerDay: 0,
  llmProviders: [],
};
const options = process.env.TEST_REDIS ? {} : { redisClient: () => new FakeRedis() };

test('fans on both instances see every ball, and the match survives losing one', async () => {
  const apps = [];
  for (let i = 0; i < 2; i++) {
    const app = await createApp(config, options);
    app.port = await app.start(0);
    apps.push(app);
  }
  const db = apps[1].store.db;
  try {
    const seqs = [[], []];
    const sockets = apps.map((app, i) => {
      const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws?matchId=demo&since=0`);
      ws.on('message', (raw) => {
        const m = JSON.parse(raw);
        if (m.type === 'ball') seqs[i].push(m.seq);
      });
      return ws;
    });
    const reach = async (n, who) => {
      const end = Date.now() + 15_000;
      while (!who.every((i) => (seqs[i].at(-1) ?? 0) >= n)) {
        assert.ok(Date.now() < end, `no ball ${n}; got ${seqs.map((s) => s.at(-1))}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    await reach(10, [0, 1]);
    // Only one instance bowls. Stop that one; the other must take over.
    await apps[0].stop();
    await reach(seqs[1].at(-1) + 10, [1]);
    for (const list of seqs) assert.deepEqual(list, list.map((_, i) => i + 1));
    sockets[1].close();
  } finally {
    await db.dropDatabase();
    await apps[1].stop();
  }
});
