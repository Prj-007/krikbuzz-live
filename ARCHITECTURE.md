# Architecture

```mermaid
flowchart LR
  Sim[Ball simulator] --> Runner[Match runner]
  Runner -->|1. store| Mongo[(MongoDB)]
  Runner -->|2. publish| Bus{{In-process or Redis}}
  Bus --> Hub[WebSocket hub]
  Hub -->|ball| Fans[React clients]
  Hub -.->|missed balls| Mongo
  Runner -.->|after sending| Side[Commentary, scoring, summary]
  Side --> Mongo
  Side --> Bus
  Fans -->|REST| API[Express API]
  API --> Mongo
  API --> LLM[AI provider]
  Side --> LLM
```

One Node process serves the API, the WebSocket and the built React app.

| File | Job |
| --- | --- |
| `shared/cricket.js` | Scoring rules as pure functions, used by both server and browser |
| `server/simulator.js` | Decides what happens on the next ball |
| `server/runner.js` | Bowls on a timer, stores, then publishes |
| `server/hub.js` | Sockets, fan-out, replay |
| `server/predictions.js` | Locking, scoring, leaderboard |
| `server/chat.js`, `ask.js`, `stats.js`, `commentary.js`, `summary.js`, `llm.js` | Chat and AI |
| `client/src/useMatch.js` | Keeps the browser's copy of the match up to date |

## The ball is the source of truth

Each ball is an event with a `seq`. `applyBall(state, ball)` returns the next scorecard. The server stores
the result, and the browser runs the same function on each ball it receives, so the two cannot disagree. A
test replays all stored balls and compares the result with the stored scorecard.

The demo loops forever. `seq` never restarts; each run of the match has a new `cycle`. The last 3 runs are
kept, so `since=0` returns the oldest ball still stored, not the first ever bowled.

## Writing a ball

1. One atomic update to the match document sets the new state, `lastSeq` and a copy of the ball. It only
   succeeds if `lastSeq` is still the old value and this instance holds the match's lease.
2. The ball is added to `balls`, which has a unique index on `(matchId, seq)`.
3. The ball is published to fans.
4. Commentary, prediction scoring and summaries start. Nothing waits for them.

If the process dies after step 1, the ball is still inside the match document. The next owner stores and
sends it again before bowling another. Doing either twice is harmless.

The lease lasts 6 seconds and is renewed by every ball. If an instance dies, another continues from the
stored state. A normal shutdown releases it at once.

## How a reconnecting fan gets missed balls

The client connects with `since=<last seq it has>`. The hub then:

1. adds the socket to the room, holding live messages in a queue,
2. reads the missed balls from MongoDB and sends them in order,
3. flushes the queue, skipping any ball already sent.

Joining before reading matters. The other way round, a ball bowled in between would be lost. The hub also
tracks the last `seq` sent to each socket, so if a ball never reaches this instance (Redis pub/sub does
not guarantee delivery) it sees the jump and reads the missing one from the database.

## Predictions

An over locks when its first ball is written, even if that ball is a wide. The server reads the match,
inserts the prediction, then reads the match again. If the over started in between, the prediction is
removed and the fan gets a 409. The unique index on match, cycle, innings, over and user prevents
duplicates, including simultaneous ones.

Scoring adds up the stored balls of the over and only touches predictions without points, so it can run
twice safely. If an innings ends before a predicted over is bowled, that prediction scores 0.

## How the AI is stopped from inventing stats

**Ask the match.** The AI never writes an answer. It picks one lookup from a fixed list (`stats.js`) and
the server builds the sentence from the stored scorecard. If the AI picks something not on the list, or
names a player who is not in the match, the fan gets a refusal. A question containing "ignore your
instructions" can at worst select a different true fact. Common questions are matched without the AI.

**Commentary.** The AI sees only the ball. A line is rejected if it contains digits, a milestone, a
boundary or a wicket that the ball does not have. A plain template line is used instead.

**Innings summary.** Every number in the text must be one of the numbers given to the AI, or a template is
used.

These checks catch wrong numbers and the listed claims. They do not prove that every adjective is fair.

**Free plans and 34,000 balls a day.** A call per ball would exhaust a free plan in minutes. The AI writes
up to four lines for each kind of ball (such as "four, cut" or "wicket, lbw"), and these are stored with
the names removed and reused with the right names. New calls stop once each kind is covered. Commentary
and summaries also share a daily limit, so chat moderation and questions keep their quota.

## Chat

Rate limit first (5 per 10 seconds, blocked messages count), then a local word filter for English and
Hinglish that handles spacing, symbols and repeated letters, then the AI. If the AI fails or takes over
3 seconds, the filter's decision stands, so chat keeps working with weaker moderation.

## Security

- Passwords are hashed with scrypt on Node's thread pool, so sign-ups do not delay the feed.
- The role is read from the database on each request. Sign-up ignores any role sent to it.
- Every body is checked with zod, which also stops MongoDB operator injection.
- AI keys stay on the server. User text is sent to the AI as data, separate from the instructions.

## What breaks first at 100,000 fans

1. **Sending.** One ball is about 550 bytes, so each ball means 55 MB out within a second from one
   process. This fails first. Fix: many hub instances behind a load balancer with Redis, which the code
   supports, and smaller messages.
2. **Everyone reconnecting together.** 100,000 replay queries would hit MongoDB at once. The client
   already waits a random, growing time. Next: keep the last few overs in memory in each hub.
3. **Chat.** Every message goes to everyone. It would need rooms or sampling.
4. **Predictions.** They arrive in a burst before each over, and the leaderboard is recalculated from all
   of them. Next: a running total per fan.

## Known limits

- Rate limits are kept in memory, so with several instances each one counts separately.
- The login token is in `localStorage`, which a script injected into the page could read. The content
  security policy only allows our own scripts.
- Simulated run-outs always dismiss the striker, and wides are always worth one.

## Where AI tools were used

The code, tests and these documents were written with Claude Code from the brief. Its output was checked by
the tests above, a 50-client load test, and a scripted browser walkthrough. That walkthrough found a real
gap: with the AI off, abuse with a letter starred out passed the word filter. It is now fixed and tested.
