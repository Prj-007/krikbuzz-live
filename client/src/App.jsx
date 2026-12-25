import { useEffect, useRef, useState } from 'react';
import { api, readStored, store } from './api.js';
import { Ask } from './Ask.jsx';
import { AuthDialog } from './AuthDialog.jsx';
import { Chat } from './Chat.jsx';
import { Live } from './Live.jsx';
import { Scoreboard } from './Scoreboard.jsx';
import { Scorecard } from './Scorecard.jsx';
import { Table } from './Table.jsx';
import { useMatch } from './useMatch.js';

const MATCH_ID = 'demo';
const TABS = [
  ['live', 'Live'],
  ['scorecard', 'Scorecard'],
  ['table', 'Predictions'],
  ['chat', 'Chat'],
  ['ask', 'Ask'],
];

function useWideScreen() {
  const query = '(min-width: 960px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

export function App() {
  const match = useMatch(MATCH_ID);
  const [session, setSession] = useState(() => readStored('session'));
  const [mine, setMine] = useState([]);
  const [authOpen, setAuthOpen] = useState(false);
  const wide = useWideScreen();
  const [tab, setTab] = useState('live');

  function changeSession(next) {
    setSession(next);
    store('session', next);
    if (!next) setMine([]);
  }
  const token = session?.token;

  // My predictions are read again whenever the leaderboard changes, which is when overs are scored
  useEffect(() => {
    if (!token) return;
    let current = true;
    api(`/matches/${MATCH_ID}/predictions/me`, { token })
      .then((r) => current && setMine(r.predictions))
      .catch((e) => current && e.status === 401 && changeSession(null));
    return () => (current = false);
  }, [token, match.leaderboard]);

  if (match.phase === 'loading') return <Loading />;
  if (match.phase === 'error') {
    return (
      <main className="full-page">
        <h1>The match did not load</h1>
        <p>We keep trying in the background. Check your connection, or try now.</p>
        <button className="primary" onClick={match.retry}>
          Try again
        </button>
      </main>
    );
  }

  const shared = { matchId: MATCH_ID, match, session, onNeedLogin: () => setAuthOpen(true) };
  const live = <Live {...shared} mine={mine} onPredicted={(p) => setMine((list) => [p, ...list])} />;
  // On a wide screen the live feed stays on the left and the tabs fill the right
  const tabs = wide ? TABS.slice(1) : TABS;
  const active = wide && tab === 'live' ? 'scorecard' : tab;
  const panels = {
    live,
    scorecard: <Scorecard state={match.state} />,
    table: <Table leaderboard={match.leaderboard} mine={mine} session={session} onNeedLogin={shared.onNeedLogin} />,
    chat: <Chat {...shared} />,
    ask: <Ask {...shared} />,
  };

  return (
    <>
      <a className="skip-link" href="#panel">
        Skip to match details
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            Krikbuzz <b>Live</b>
          </span>
          {session ? (
            <span className="account">
              <span className="account-name">{session.user.name}</span>
              <button className="link" onClick={() => changeSession(null)}>
                Log out
              </button>
            </span>
          ) : (
            <button className="link" onClick={() => setAuthOpen(true)}>
              Log in
            </button>
          )}
        </div>
      </header>
      <Scoreboard match={match} />
      <main className="layout">
        {wide && <section aria-label="Live feed">{live}</section>}
        <div className="tabbed">
          <Tabs tabs={tabs} active={active} onChange={setTab} />
          <section id="panel" role="tabpanel" aria-labelledby={`tab-${active}`} tabIndex={-1}>
            {panels[active]}
          </section>
        </div>
      </main>
      <Announcer ball={match.balls[0]} />
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSession={changeSession} />}
    </>
  );
}

function Tabs({ tabs, active, onChange }) {
  const refs = useRef({});
  function onKeyDown(event) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = tabs.findIndex(([id]) => id === active);
    const [next] = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next);
    refs.current[next].focus();
  }
  return (
    <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={onKeyDown}>
      {tabs.map(([id, label]) => (
        <button
          key={id}
          id={`tab-${id}`}
          ref={(el) => (refs.current[id] = el)}
          role="tab"
          aria-selected={id === active}
          aria-controls="panel"
          tabIndex={id === active ? 0 : -1}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Tells screen readers about wickets and over ends. Every ball would be too much. */
function Announcer({ ball }) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!ball) return;
    const { score } = ball;
    const total = `${score.team} ${score.runs} for ${score.wickets}`;
    if (ball.result) setText(ball.result);
    else if (ball.wicket) setText(`Wicket. ${ball.striker} out. ${total}.`);
    else if (ball.overEnd) setText(`End of over ${ball.over}. ${total}.`);
  }, [ball]);
  return (
    <div className="visually-hidden" aria-live="polite">
      {text}
    </div>
  );
}

function Loading() {
  return (
    <main className="loading" aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading the match
      </p>
      <div className="skeleton tall" />
      {[1, 2, 3, 4, 5].map((n) => (
        <div key={n} className="skeleton" />
      ))}
    </main>
  );
}
