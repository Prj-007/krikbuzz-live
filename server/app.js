import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import { nextOver, scoreOf } from '../shared/cricket.js';
import { askBody, createAsk } from './ask.js';
import { createAuth, loginBody, signupBody } from './auth.js';
import { createBus } from './bus.js';
import { chatBody, createChat } from './chat.js';
import { createCommentary } from './commentary.js';
import { connect } from './db.js';
import { ApiError } from './errors.js';
import { createHub } from './hub.js';
import { createLlm } from './llm.js';
import { createPredictions, predictionBody } from './predictions.js';
import { RateLimiter } from './rateLimit.js';
import { createRunner } from './runner.js';
import { createSummaries } from './summary.js';

const CLIENT = fileURLToPath(new URL('../client/dist', import.meta.url));

export async function createApp(config, { fetch, redisClient } = {}) {
  const store = await connect(config.mongoUri);
  const bus = createBus(config.redisUrl, { channel: `krikbuzz:${store.db.databaseName}`, createClient: redisClient });
  await bus.ready;
  const llm = createLlm({ providers: config.llmProviders, backgroundPerDay: config.llmBackgroundPerDay, fetch });
  const auth = await createAuth({ store, config });
  await auth.seedAdmin();
  const predictions = createPredictions({ store, bus });
  const chat = createChat({ store, bus, llm });
  const ask = createAsk({ store, llm });
  const commentary = createCommentary({ store, bus, llm });
  const summaries = createSummaries({ store, bus, llm });
  const askLimiter = new RateLimiter(15, 60_000);

  const app = express();
  app.set('trust proxy', 1); // the host's proxy sets the real client address
  app.use(helmet({ contentSecurityPolicy: { directives: { 'connect-src': ["'self'", 'ws:', 'wss:'], 'upgrade-insecure-requests': null } } }));
  app.use(compression());
  app.use(express.json({ limit: '10kb' }));

  // Express 4 does not catch errors from async handlers by itself
  const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const parse = (schema, body) => {
    const result = schema.safeParse(body);
    if (!result.success) throw new ApiError(400, 'invalid_input', readable(result.error.issues[0]));
    return result.data;
  };
  const user = handle(auth.requireUser);
  const loadMatch = handle(async (req, _res, next) => {
    req.match = await store.matches.findOne({ _id: req.params.id });
    if (!req.match) throw new ApiError(404, 'no_such_match', 'There is no match with that id.');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  app.post('/api/auth/signup', handle(async (req, res) => res.status(201).json(await auth.signup(parse(signupBody, req.body)))));
  app.post('/api/auth/login', handle(async (req, res) => res.json(await auth.login(parse(loginBody, req.body), req.ip))));
  app.get('/api/auth/me', user, (req, res) => res.json({ user: auth.publicUser(req.user) }));

  app.get('/api/matches', handle(async (_req, res) => {
    const matches = await store.matches.find().toArray();
    res.json({ matches: matches.map(matchView) });
  }));
  app.get('/api/matches/:id', loadMatch, handle(async (req, res) => {
    res.json({ match: matchView(req.match), state: req.match.state, summaries: await summaries.latest(req.match._id) });
  }));
  app.get('/api/matches/:id/balls', loadMatch, handle(async (req, res) => {
    const since = Number(req.query.since ?? 0);
    if (!Number.isInteger(since)) throw new ApiError(400, 'invalid_input', 'since must be a whole number.');
    const balls = await store.balls
      .find({ matchId: req.match._id, seq: { $gt: since } }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray();
    res.json({ balls });
  }));

  app.get('/api/matches/:id/leaderboard', loadMatch, handle(async (req, res) => {
    res.json({ leaderboard: await predictions.leaderboard(req.match._id) });
  }));
  app.post('/api/matches/:id/predictions', user, loadMatch, handle(async (req, res) => {
    res.status(201).json({ prediction: await predictions.predict(req.user, req.match._id, parse(predictionBody, req.body)) });
  }));
  app.get('/api/matches/:id/predictions/me', user, loadMatch, handle(async (req, res) => {
    res.json({ predictions: await predictions.mine(req.user, req.match._id) });
  }));

  app.get('/api/matches/:id/chat', loadMatch, handle(async (req, res) => {
    res.json({ messages: await chat.recent(req.match._id) });
  }));
  app.post('/api/matches/:id/chat', user, loadMatch, handle(async (req, res) => {
    res.status(201).json({ message: await chat.post(req.user, req.match._id, parse(chatBody, req.body).text) });
  }));

  app.post('/api/matches/:id/ask', handle(auth.optionalUser), loadMatch, handle(async (req, res) => {
    const { question } = parse(askBody, req.body);
    const wait = askLimiter.hit(req.user ? String(req.user._id) : req.ip);
    if (wait) throw new ApiError(429, 'slow_down', `Too many questions. Try again in ${wait}s.`, { 'Retry-After': String(wait) });
    res.json(await ask(req.match._id, question));
  }));

  // Starts a match. The demo is always running, so for it this changes nothing.
  app.post('/api/matches/:id/simulate', user, auth.requireAdmin, loadMatch, handle(async (req, res) => {
    await store.matches.updateOne({ _id: req.match._id }, { $set: { running: true } });
    res.json({ matchId: req.match._id, status: 'live', alreadyRunning: req.match.running });
  }));

  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'not_found', 'No such endpoint.')));

  if (existsSync(CLIENT)) {
    app.use('/assets', express.static(`${CLIENT}/assets`, { immutable: true, maxAge: '1y' }));
    app.use(express.static(CLIENT, { maxAge: 0 }));
    app.get('*', (_req, res) => res.sendFile(`${CLIENT}/index.html`));
  }

  app.use((error, _req, res, _next) => {
    if (error instanceof ApiError) {
      return res.status(error.status).set(error.headers).json({ error: error.message, code: error.code });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'The request could not be read.', code: 'bad_request' });
    }
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on our side. Try again.', code: 'server_error' });
  });

  const httpServer = createServer(app);
  const hub = createHub({ httpServer, store, bus });
  const runner = createRunner({
    store, bus, config,
    afterBall: (ball, state) =>
      Promise.all([
        commentary.onBall(ball),
        ball.overEnd && predictions.settle(ball.matchId, state),
        ball.inningsEnd && summaries.onInningsEnd(ball, state),
      ]),
  });

  return {
    store,
    httpServer,
    async start(port) {
      await new Promise((resolve) => httpServer.listen(port, resolve));
      await runner.start();
      return httpServer.address().port;
    },
    async stop() {
      await runner.stop(); // hands the match to another instance straight away
      commentary.stop();
      hub.close();
      httpServer.closeAllConnections();
      await new Promise((resolve) => httpServer.close(resolve));
      await bus.close();
      await store.close();
    },
  };
}

function readable(issue) {
  const field = issue.path.join('.');
  return field && !issue.message.toLowerCase().includes(field) ? `${field}: ${issue.message}` : issue.message;
}

function matchView(match) {
  const { state } = match;
  const next = state ? nextOver(state) : { innings: 1, over: 1 };
  return {
    id: match._id,
    name: match.name,
    status: match.running ? 'live' : state ? 'complete' : 'scheduled',
    teams: state?.teams.map(({ name, short }) => ({ name, short })) ?? [],
    lastSeq: match.lastSeq,
    innings: state ? state.current + 1 : 1,
    over: state ? state.innings[state.current].over : 0,
    nextOver: { innings: next.innings, over: next.over },
    scores: state?.innings.map(scoreOf) ?? [],
    result: state?.result ?? null,
  };
}
