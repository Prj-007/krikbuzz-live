import Redis from 'ioredis';

/**
 * Carries messages from the instance that produced them to every instance's WebSocket hub.
 * Without REDIS_URL there is one instance and messages go straight to its hub.
 */
export function createBus(redisUrl, { createClient = (url) => new Redis(url) } = {}) {
  let deliver = () => {};
  if (!redisUrl) {
    return { onMessage: (fn) => (deliver = fn), publish: async (msg) => deliver(msg), close: async () => {} };
  }

  const CHANNEL = 'krikbuzz';
  const pub = createClient(redisUrl);
  const sub = createClient(redisUrl);
  for (const client of [pub, sub]) client.on('error', (e) => console.error('redis:', e.message));
  sub.on('message', (_channel, text) => deliver(JSON.parse(text)));
  const ready = sub.subscribe(CHANNEL);
  return {
    ready,
    onMessage: (fn) => (deliver = fn),
    // Our own subscription brings the message back, so it is not delivered here as well.
    // If Redis is down, fans on this instance still get it.
    publish: (msg) => pub.publish(CHANNEL, JSON.stringify(msg)).catch(() => deliver(msg)),
    async close() {
      pub.disconnect();
      sub.disconnect();
    },
  };
}
