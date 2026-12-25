import { WebSocketServer } from 'ws';

const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1_000_000;

/**
 * Keeps the open sockets of each match and sends every message to all of them.
 *
 * The promise to a fan: after `since`, balls arrive in order, none missing, none twice.
 *   1. The socket joins the room first, with live messages held in a queue.
 *   2. Missed balls are read from the database and sent.
 *   3. The queue is flushed; balls already sent in step 2 are skipped by seq.
 */
export function createHub({ httpServer, store, bus }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map(); // matchId -> Set of fans

  httpServer.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') return socket.destroy();
    try {
      const matchId = url.searchParams.get('matchId') ?? '';
      const match = await store.matches.findOne({ _id: matchId }, { projection: { lastSeq: 1 } });
      if (!match) return socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      const since = parseSince(url.searchParams.get('since'), match.lastSeq);
      wss.handleUpgrade(req, socket, head, (ws) => join(ws, matchId, since, match.lastSeq));
    } catch (error) {
      console.error('ws upgrade:', error.message);
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    }
  });

  async function join(ws, matchId, since, lastSeq) {
    const fan = { ws, matchId, lastSeq: since, queue: null, alive: true };
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(fan);
    ws.on('pong', () => (fan.alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => rooms.get(matchId)?.delete(fan));
    ws.send(JSON.stringify({ type: 'hello', matchId, lastSeq }));
    if (since !== null) await replay(fan);
  }

  async function replay(fan) {
    fan.queue ??= [];
    try {
      const missed = store.balls
        .find({ matchId: fan.matchId, seq: { $gt: fan.lastSeq } }, { projection: { _id: 0 } })
        .sort({ seq: 1 });
      for await (const ball of missed) {
        send(fan, JSON.stringify(toMessage(ball)));
        fan.lastSeq = ball.seq;
      }
    } catch (error) {
      console.error('replay:', error.message);
      return fan.ws.terminate(); // the client reconnects with its last seq
    }
    const held = fan.queue;
    fan.queue = null;
    for (const { msg, text } of held) if (isNew(fan, msg)) forward(fan, msg, text);
  }

  const isNew = (fan, msg) => msg.type !== 'ball' || fan.lastSeq === null || msg.seq > fan.lastSeq;

  function forward(fan, msg, text) {
    send(fan, text);
    if (msg.type === 'ball') fan.lastSeq = msg.seq;
  }

  function send(fan, text) {
    // A phone that cannot keep up is dropped rather than filling the server's memory.
    // It reconnects with its last seq and catches up from the database.
    if (fan.ws.bufferedAmount > MAX_BUFFERED_BYTES) return fan.ws.terminate();
    if (fan.ws.readyState === fan.ws.OPEN) fan.ws.send(text);
  }

  bus.onMessage((msg) => {
    const text = JSON.stringify(msg); // once, not once per fan
    for (const fan of rooms.get(msg.matchId) ?? []) {
      if (fan.queue) fan.queue.push({ msg, text });
      else if (!isNew(fan, msg)) continue;
      else if (msg.type === 'ball' && fan.lastSeq !== null && msg.seq > fan.lastSeq + 1) {
        // A ball never reached this instance (for example Redis dropped it): fetch it.
        fan.queue = [{ msg, text }];
        replay(fan);
      } else forward(fan, msg, text);
    }
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const fan of room) {
        if (!fan.alive) fan.ws.terminate();
        fan.alive = false;
        if (fan.ws.readyState === fan.ws.OPEN) fan.ws.ping();
      }
    }
  }, HEARTBEAT_MS);

  return {
    close() {
      clearInterval(heartbeat);
      // 1012 = service restart: clients reconnect straight away
      for (const room of rooms.values()) for (const fan of room) fan.ws.close(1012);
      wss.close();
    },
  };
}

export const toMessage = (ball) => ({ type: 'ball', ...ball });

/** null means "live only". A seq from the future is treated as "up to date". */
export function parseSince(raw, lastSeq) {
  if (raw === null || raw === '') return null;
  const since = Number(raw);
  return Number.isInteger(since) ? Math.min(Math.max(since, 0), lastSeq) : null;
}
