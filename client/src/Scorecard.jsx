import { useState } from 'react';
import { formatOvers, runRate } from '../../shared/cricket.js';

export function Scorecard({ state }) {
  const [picked, setPicked] = useState(null); // null follows the innings being played
  if (!state) return <p className="empty">The scorecard appears after the first ball.</p>;
  const index = picked !== null && state.innings[picked] ? picked : state.current;
  const inn = state.innings[index];
  const atCrease = (i) => inn.over > 0 && !inn.closed && (i === inn.striker || i === inn.nonStriker);
  const batted = inn.batters.filter((b, i) => b.balls || b.out || atCrease(i));
  const yetToBat = inn.batters.filter((b) => !batted.includes(b));
  const bowled = inn.bowlers.filter((b) => b.legalBalls || b.runs);
  const e = inn.extras;

  return (
    <div className="card-stack">
      <div className="switch" role="group" aria-label="Innings">
        {state.innings.map((x, i) => (
          <button key={i} aria-pressed={i === index} onClick={() => setPicked(i)}>
            {x.short} {x.runs}/{x.wickets}
          </button>
        ))}
      </div>

      <table>
        <caption>{inn.team} batting</caption>
        <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead>
        <tbody>
          {batted.map((b) => (
            <tr key={b.name}>
              <th scope="row">{b.name}<small>{b.out ?? 'not out'}</small></th>
              <td className="strong">{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
              <td>{b.balls ? Math.round((b.runs * 100) / b.balls) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="card-line">
        Extras {e.wide + e.noball + e.bye + e.legbye} (wd {e.wide}, nb {e.noball}, b {e.bye}, lb {e.legbye})
      </p>
      <p className="card-line strong">
        Total {inn.runs}/{inn.wickets} in {formatOvers(inn.legalBalls)} overs, run rate {runRate(inn.runs, inn.legalBalls).toFixed(2)}
      </p>
      {yetToBat.length > 0 && <p className="card-line">Yet to bat: {yetToBat.map((b) => b.name).join(', ')}</p>}

      {bowled.length > 0 && (
        <table>
          <caption>{inn.bowlingTeam} bowling</caption>
          <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead>
          <tbody>
            {bowled.map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}</th>
                <td>{formatOvers(b.legalBalls)}</td><td>{b.runs}</td><td className="strong">{b.wickets}</td>
                <td>{runRate(b.runs, b.legalBalls).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {inn.fallOfWickets.length > 0 && (
        <p className="card-line">
          Fall of wickets: {inn.fallOfWickets.map((f) => `${f.runs}/${f.wicket} (${f.player}, ${f.overs})`).join(', ')}
        </p>
      )}
    </div>
  );
}
