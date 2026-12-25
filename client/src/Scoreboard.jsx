import { formatOvers, runRate } from '../../shared/cricket.js';

/** Colour is never the only signal: the chip always carries its label too. */
export function BallChip({ label }) {
  const kind = label.startsWith('W')
    ? 'wicket'
    : label === '4'
      ? 'four'
      : label === '6'
        ? 'six'
        : /[a-z]/.test(label)
          ? 'extra'
          : '';
  return <span className={`chip ${kind}`}>{label === '0' ? '•' : label}</span>;
}

export function Scoreboard({ match }) {
  const { state, connection, savedAt } = match;
  if (!state)
    return (
      <div className="scoreboard">
        <p>The first ball is on its way.</p>
      </div>
    );

  const inn = state.innings[state.current];
  const first = state.innings[0];
  const need = inn.target === null ? 0 : inn.target - inn.runs;
  const ballsLeft = 120 - inn.legalBalls;
  const batters = [inn.striker, inn.nonStriker].map((i) => inn.batters[i]);
  const bowlerName = match.balls[0]?.innings === state.current + 1 ? match.balls[0].bowler : null;
  const bowler = inn.bowlers.find((b) => b.name === bowlerName);

  return (
    <>
      <section className="scoreboard" aria-label="Score">
        <div className="scoreboard-inner">
          <p className="fixture">
            {state.teams[0].name} v {state.teams[1].name}
            <ConnectionBadge connection={connection} savedAt={savedAt} />
          </p>
          <div className="score-row">
            <h1 className="score">
              <span className="score-team">{inn.short}</span>
              <span className="score-runs">
                {inn.runs}/{inn.wickets}
              </span>
            </h1>
            <dl className="score-facts">
              <div>
                <dt>Overs</dt>
                <dd>{formatOvers(inn.legalBalls)}</dd>
              </div>
              <div>
                <dt>Run rate</dt>
                <dd>{runRate(inn.runs, inn.legalBalls).toFixed(2)}</dd>
              </div>
              {inn.target !== null && need > 0 && ballsLeft > 0 && (
                <div>
                  <dt>Required</dt>
                  <dd>{runRate(need, ballsLeft).toFixed(2)}</dd>
                </div>
              )}
            </dl>
          </div>
          <p className="situation">
            {state.result
              ? `${state.result}. Next match starts now.`
              : inn.target !== null
                ? `Need ${need} from ${ballsLeft} balls. ${first.short} made ${first.runs}/${first.wickets}.`
                : state.freeHit
                  ? 'Free hit coming up.'
                  : state.previousResult && inn.over < 3
                    ? `First innings. Last match: ${state.previousResult}.`
                    : 'First innings.'}
          </p>
        </div>
      </section>
      <section className="at-crease" aria-label="At the crease">
        <div className="scoreboard-inner crease">
          <ul aria-label="Batting now">
            {batters.map((b, i) => (
              <li key={b.name}>
                <span>
                  {b.name}
                  {i === 0 && (
                    <span aria-label=" on strike" role="img">
                      {' '}
                      *
                    </span>
                  )}
                </span>
                <span className="figures">
                  {b.runs} <small>({b.balls})</small>
                </span>
              </li>
            ))}
            {bowler && (
              <li className="bowler">
                <span>{bowler.name}</span>
                <span className="figures">
                  {bowler.wickets}/{bowler.runs} <small>({formatOvers(bowler.legalBalls)})</small>
                </span>
              </li>
            )}
          </ul>
          <div className="this-over" role="group" aria-label={`Over ${inn.over}: ${inn.thisOver.join(', ')}`}>
            <span aria-hidden="true">{inn.over ? `Over ${inn.over}` : ''}</span>
            <span className="chips" aria-hidden="true">
              {inn.thisOver.map((label, i) => (
                <BallChip key={i} label={label} />
              ))}
            </span>
          </div>
        </div>
      </section>
    </>
  );
}

function ConnectionBadge({ connection, savedAt }) {
  if (connection === 'live') return <span className="badge live">Live</span>;
  const time = savedAt && new Date(savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <span className="badge" role="status">
      {time ? `Offline, saved ${time}` : connection === 'connecting' ? 'Connecting' : 'Reconnecting'}
    </span>
  );
}
