import { createApp } from './app.js';
import { config } from './config.js';

const app = await createApp(config);
const port = await app.start(config.port);
console.log(`Krikbuzz Live on http://localhost:${port} (AI: ${config.llmProviders.map((p) => p.name).join(', ') || 'off'})`);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await app.stop();
    process.exit(0);
  });
}
