export function Table({ leaderboard, mine, session, onNeedLogin }) {
  return (
    <div className="card-stack">
      {leaderboard.length ? (
        <table>
          <caption>Leaderboard</caption>
          <thead><tr><th scope="col">Fan</th><th scope="col">Played</th><th scope="col">Exact</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {leaderboard.map((row, i) => (
              <tr key={row.userId} className={row.userId === session?.user.id ? 'me' : ''}>
                <th scope="row"><span className="rank">{i + 1}</span>{row.name}{row.userId === session?.user.id && ' (you)'}</th>
                <td>{row.predictions}</td><td>{row.correct}</td><td className="strong">{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No predictions yet. Call the next over from the live feed and you go top.</p>
      )}

      <h2>Your predictions</h2>
      {!session ? (
        <p className="empty">
          <button className="primary" onClick={onNeedLogin}>Log in to predict</button>
        </p>
      ) : mine.length ? (
        <ul className="my-predictions">
          {mine.slice(0, 10).map((p) => (
            <li key={p.id}>
              <span>Innings {p.innings}, over {p.over}: <b>{p.bucket}</b></span>
              <span>{p.points === null ? 'Waiting' : p.actualRuns === null ? 'Over not bowled' : `${p.actualRuns} runs, ${p.points} points`}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">You have not predicted an over yet.</p>
      )}
    </div>
  );
}
