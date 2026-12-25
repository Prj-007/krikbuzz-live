// Starts the real server on a real MongoDB, with a fake AI provider.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../../server/app.js';

const db = `krikbuzz_test_${process.pid}`;
const config = {
  mongoUri: `${process.env.TEST_MONGO ?? 'mongodb://127.0.0.1:27017'}/${db}`,
  redisUrl: process.env.TEST_REDIS ?? null,
  jwtSecret: 'test',
  adminEmail: 'admin@test.dev',
  adminPassword: 'admin-password',
  ballIntervalMs: 150,
  llmBackgroundPerDay: 1000,
  llmProviders: [{ name: 'fake', url: 'http://llm', key: 'k', model: 'm' }],
};

// Stands in for the AI provider. It misbehaves on purpose.
export const llm = { mode: 'ok' };
async function fakeLlm(_url, { body }) {
  if (llm.mode === 'down') throw new Error('offline');
  const { messages } = JSON.parse(body);
  const data = JSON.parse(messages[1].content);
  let reply = {};
  if (data.text) reply = { block: /idiot/.test(data.text) };
  if (data.balls) reply = { lines: data.balls.map((b) => ({ seq: b.seq, text: b.seq % 2 ? `${b.batter} faces up to ${b.bowler} there` : 'That brings up 9999 runs!' })) };
  if (data.question) reply = /prompt/.test(data.question) ? { stat: 'constructor' } : /kohli/i.test(data.question) ? { stat: 'player', player: 'Virat Kohli' } : { stat: 'none' };
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
}

export let app, fan, admin;
let base, wsBase;
export const call = async (method, path, body, token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
export const signup = async (name) =>
  (await call('POST', '/api/auth/signup', { email: `${name}@test.dev`, password: 'password1', name })).body;
export const until = async (check, ms = 15_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};
export function listen(since) {
  const ws = new WebSocket(`${wsBase}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`);
  const messages = [];
  ws.on('message', (raw) => messages.push({ ...JSON.parse(raw), receivedAt: Date.now() }));
  return { ws, messages, balls: () => messages.filter((m) => m.type === 'ball') };
}
export const assertNoGaps = (balls) => balls.forEach((b, i) => i && assert.equal(b.seq, balls[i - 1].seq + 1));

before(async () => {
  app = await createApp(config, { fetch: fakeLlm });
  const port = await app.start(0);
  base = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}`;
  fan = await signup('fan');
  admin = (await call('POST', '/api/auth/login', { email: 'admin@test.dev', password: 'admin-password' })).body;
  await until(async () => (await call('GET', '/api/matches/demo')).body.match.lastSeq > 3);
});
after(async () => {
  await app.store.db.dropDatabase();
  await app.stop();
});
