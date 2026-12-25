import Redis from 'ioredis';

/**
 * Carries messages from the instance that produced them to every instance's WebSocket hub.
 * Without REDIS_URL there is one instance and messages go straight to its hub.
 * `channel` must differ between deployments that share a Redis, or their matches would mix.
 */
export function createBus(redisUrl, { channel, createClient = (url) => new Redis(url) } = {}) {
  let deliver = () => {};
  if (!redisUrl) {
    return { onMessage: (fn) => (deliver = fn), publish: async (msg) => deliver(msg), close: async () => {} };
  }

  const pub = createClient(redisUrl);
  const sub = createClient(redisUrl);
  for (const client of [pub, sub]) client.on('error', (e) => console.error('redis:', e.message));
  sub.on('message', (_channel, text) => deliver(JSON.parse(text)));
  const ready = sub.subscribe(channel);
  return {
    ready,
    onMessage: (fn) => (deliver = fn),
    // Our own subscription brings the message back, so it is not delivered here as well.
    // If Redis is down, fans on this instance still get it.
    publish: (msg) => pub.publish(channel, JSON.stringify(msg)).catch(() => deliver(msg)),
    async close() {
      pub.disconnect();
      sub.disconnect();
    },
  };
}
