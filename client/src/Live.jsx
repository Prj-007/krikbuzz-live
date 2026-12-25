import { Fragment, useState } from 'react';
import { BUCKETS, ballLabel, nextOver } from '../../shared/cricket.js';
import { api } from './api.js';
import { BallChip } from './Scoreboard.jsx';

export function Live({ match, mine, onPredicted, ...rest }) {
  return (
    <>
      {match.state && <PredictCard state={match.state} mine={mine} onPredicted={onPredicted} {...rest} />}
      <Feed balls={match.balls} summaries={match.summaries} />
    </>
  );
}

const BUCKET_LABELS = { '0-5': '0 to 5', '6-10': '6 to 10', '11+': '11 or more' };

function PredictCard({ matchId, state, mine, session, onNeedLogin, onPredicted }) {
  const [sending, setSending] = useState(null);
  const [error, setError] = useState(null);
  const next = nextOver(state);
  const made = mine.find((p) => p.cycle === next.cycle && p.innings === next.innings && p.over === next.over);
  const key = `${next.cycle}-${next.innings}-${next.over}`;

  async function predict(bucket) {
    if (!session) return onNeedLogin();
    setSending(bucket);
    setError(null);
    try {
      const { prediction } = await api(`/matches/${matchId}/predictions`, {
        method: 'POST',
        token: session.token,
        body: { innings: next.innings, over: next.over, bucket },
      });
      onPredicted(prediction);
    } catch (e) {
      setError({ key, text: e.message });
    }
    setSending(null);
  }

  const picked = made?.bucket;
  return (
    <section className="predict" aria-labelledby="predict-title">
      <h2 id="predict-title">Runs in over {next.over}{next.innings !== state.current + 1 && ', next innings'}?</h2>
      <div className="buckets">
        {BUCKETS.map((b) => (
          <button key={b} aria-pressed={picked === b} disabled={Boolean(picked) || sending !== null} onClick={() => predict(b)}>
            {BUCKET_LABELS[b]}
          </button>
        ))}
      </div>
      <p className="hint" role="status">
        {error?.key === key
          ? error.text
          : picked
            ? 'Locked in. Points arrive when the over ends.'
            : 'Closes when the over starts. 10 points for the right range, 3 for the one next to it.'}
      </p>
    </section>
  );
}

function Feed({ balls, summaries }) {
  if (!balls.length) return <p className="empty">No balls yet. The feed fills up as soon as play starts.</p>;
  return (
    <ol className="feed" aria-label="Ball by ball, latest first">
      {balls.map((ball) => {
        const summary = ball.inningsEnd && summaries.find((s) => s.cycle === ball.cycle && s.innings === ball.innings);
        return (
          <Fragment key={ball.seq}>
            {summary && <InningsSummary summary={summary} />}
            {ball.overEnd && (
              <li className="over-end">
                <span>End of over {ball.over}</span>
                <span className="figures">{ball.score.team} {ball.score.runs}/{ball.score.wickets}</span>
              </li>
            )}
            <li className="ball">
              <span className="ball-number">{ball.ball}</span>
              <BallChip label={ballLabel(ball)} />
              <p>
                {ball.commentary ?? `${ball.bowler} to ${ball.striker}`}
                {ball.freeHit && <span className="tag">Free hit</span>}
              </p>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function InningsSummary({ summary }) {
  return (
    <li className="summary">
      <h3>{summary.team} innings</h3>
      <p>{summary.summary}</p>
      <ul>{summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
    </li>
  );
}
