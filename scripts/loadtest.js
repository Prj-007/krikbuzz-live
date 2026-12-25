// The brief's realtime test, against any deployment:
//   node scripts/loadtest.js https://your-app.example 50 40
// Opens N sockets for S seconds, drops half of them midway and reconnects with the last seq.
import WebSocket from 'ws';

const base = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
const count = Number(process.argv[3] ?? 50);
const seconds = Number(process.argv[4] ?? 40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fans = Array.from({ length: count }, () => ({ seqs: [], live: new Map(), replayed: 0 }));
function open(fan, since) {
  const query = since === undefined ? '' : `&since=${since}`;
  fan.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo${query}`);
  fan.ws.on('error', (e) => console.error('socket:', e.message));
  fan.ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'hello') fan.liveFrom = msg.lastSeq;
    if (msg.type !== 'ball') return;
    fan.seqs.push(msg.seq);
    if (msg.seq > fan.liveFrom) fan.live.set(msg.seq, { lag: Date.now() - msg.at, at: Date.now() });
    else fan.replayed += 1;
  });
}

// The server's clock may differ from ours, so measure the difference first
const { headers } = await fetch(`${base}/api/health`);
console.log(`server clock is about ${Math.round((Date.parse(headers.get('date')) - Date.now()) / 1000)}s ahead of this one`);

for (const fan of fans) open(fan);
await sleep(seconds * 500);
const dropped = fans.slice(0, Math.floor(count / 2));
for (const fan of dropped) fan.ws.close();
await sleep(8000);
for (const fan of dropped) open(fan, fan.seqs.at(-1));
await sleep(seconds * 500);
for (const fan of fans) fan.ws.close();

const gaps = fans.filter((f) => f.seqs.some((s, i) => i && s !== f.seqs[i - 1] + 1)).length;
const lags = fans.flatMap((f) => [...f.live.values()].map((x) => x.lag)).sort((a, b) => a - b);
const arrivals = new Map();
for (const f of fans) for (const [seq, { at }] of f.live) arrivals.set(seq, [...(arrivals.get(seq) ?? []), at]);
const spread = Math.max(...[...arrivals.values()].map((a) => Math.max(...a) - Math.min(...a)));
const times = [...arrivals.values()].map((a) => Math.min(...a)).sort((a, b) => a - b);
const pause = Math.max(...times.slice(1).map((t, i) => t - times[i]));
const p = (q) => lags[Math.floor((lags.length - 1) * q)];

console.log(`${count} fans, ${arrivals.size} live balls, ${dropped.length} reconnects`);
console.log(`fans with a missing, repeated or out-of-order ball: ${gaps}`);
console.log(`balls replayed after reconnecting: ${dropped.map((f) => f.replayed).join(' ')}`);
console.log(`delay from bowled to received: p50 ${p(0.5)}ms, p99 ${p(0.99)}ms, max ${p(1)}ms (includes clock difference)`);
console.log(`first fan to last fan, same ball: at most ${spread}ms`);
console.log(`longest wait between balls: ${pause}ms`);
process.exitCode = gaps || !lags.length ? 1 : 0;
