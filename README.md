# Krikbuzz Live

A real-time cricket match centre. Every fan sees each ball within a second, catches up after losing
network, predicts the next over, chats, and asks questions that are answered from the scorecard.

Built with MongoDB, Express, React and Node, with `ws` for WebSockets. Design notes are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

Needs Node 20.19+ (22 recommended) and MongoDB.

```bash
npm install
cp .env.example .env     # works as it is; add an AI key to turn the AI on
npm run build
npm start                # http://localhost:4000
```

For development, run `npm run dev:server` and `npm run dev:client` in two terminals.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | in production | Database |
| `JWT_SECRET` | in production | Signs login tokens |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | for an admin | Creates the admin at startup. Sign-up only ever creates fans |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | any one | AI. With several, the next is used when one fails |
| `REDIS_URL` | for 2+ instances | Carries live messages between instances |

## Test it

```bash
npm test                                          # needs MongoDB running
node scripts/loadtest.js https://your-app 50 40   # 50 fans, 40 s, half of them reconnect
```

- `test/unit.test.js`: scoring rules, buckets, locking
- `test/simulation.test.js`: 300 full matches where every total must agree
- `test/ai.test.js`: abuse filter, rejection of invented facts, provider fallback
- `test/contract.test.js`, `test/realtime.test.js`: the real server and database through the public API
- `test/scale.test.js`: two instances, one of which is stopped mid-match

## API

| Endpoint | Notes |
| --- | --- |
| `GET /api/health` | `{ "status": "ok" }` |
| `POST /api/auth/signup`, `POST /api/auth/login` | `{ token, user }` |
| `GET /api/matches`, `GET /api/matches/:id` | The second includes the full scorecard |
| `GET /api/matches/:id/balls?since=<seq>` | Every ball after `seq` |
| `POST /api/matches/:id/predictions` | `{ innings, over, bucket }`. `over` is 1 to 20. 409 if locked or repeated |
| `GET /api/matches/:id/predictions/me` | The caller's predictions |
| `GET /api/matches/:id/leaderboard` | |
| `GET`, `POST /api/matches/:id/chat` | `{ text }`. 422 if abusive, 429 above 5 per 10 seconds |
| `POST /api/matches/:id/ask` | `{ question }` → `{ answer, grounded }` |
| `POST /api/matches/:id/simulate` | Admin only. Starts a match, for example `exhibition` |
| `WS /ws?matchId=<id>&since=<seq>` | Messages have a `type`: `ball`, `commentary`, `chat`, `leaderboard`, `summary` |

Errors are `{ "error": "<message>", "code": "<code>" }`.

## What is included

All mandatory items (M1 to M7), both good-to-haves (G1, G2), and two bonuses: the app opens offline with
the last scorecard, and "Ask the match" works by voice in browsers with speech recognition.
