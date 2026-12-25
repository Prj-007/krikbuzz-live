import { useEffect, useReducer, useState } from 'react';
import { applyBall } from '../../shared/cricket.js';
import { api, readStored, store } from './api.js';

const FEED_LENGTH = 60;

const empty = { phase: 'loading', state: null, lastSeq: 0, balls: [], chat: [], leaderboard: [], summaries: [], savedAt: null };

function reducer(match, action) {
  switch (action.type) {
    case 'saved':
      return { ...match, ...action.saved, phase: 'ready' };
    case 'loaded':
      return { ...match, ...action.data, phase: 'ready', savedAt: null };
    case 'failed':
      // With a saved scorecard on screen, keep showing it
      return match.state ? match : { ...match, phase: 'error' };
    case 'ball': {
      const { type, ...ball } = action.message;
      if (ball.seq <= match.lastSeq) return match;
      return {
        ...match,
        state: applyBall(match.state, ball),
        lastSeq: ball.seq,
        balls: [ball, ...match.balls].slice(0, FEED_LENGTH),
        savedAt: null,
      };
    }
    case 'commentary': {
      const { seq, text } = action.message;
      return { ...match, balls: match.balls.map((b) => (b.seq === seq ? { ...b, commentary: text } : b)) };
    }
    case 'chat': {
      const { message } = action;
      if (match.chat.some((m) => m.id === message.id)) return match;
      return { ...match, chat: [...match.chat, message].slice(-100) };
    }
    case 'leaderboard':
      return { ...match, leaderboard: action.message.leaderboard };
    case 'summary':
      return { ...match, summaries: [action.message, ...match.summaries].slice(0, 2) };
    default:
      return match;
  }
}

async function loadMatch(id) {
  const [{ state, match, summaries }, { messages }, { leaderboard }] = await Promise.all([
    api(`/matches/${id}`),
    api(`/matches/${id}/chat`),
    api(`/matches/${id}/leaderboard`),
  ]);
  const { balls } = await api(`/matches/${id}/balls?since=${Math.max(0, match.lastSeq - FEED_LENGTH)}`);
  return {
    state,
    lastSeq: match.lastSeq,
    // Balls bowled between the two requests come again over the socket
    balls: balls.filter((b) => b.seq <= match.lastSeq).reverse(),
    chat: messages,
    leaderboard,
    summaries,
  };
}

/** Everything on screen for one match, kept up to date over a WebSocket. */
export function useMatch(id) {
  const [match, dispatch] = useReducer(reducer, empty);
  const [connection, setConnection] = useState('connecting'); // connecting | live | reconnecting
  const [attempt, setAttempt] = useState(0); // raised by the "Try again" button

  useEffect(() => {
    let stopped = false;
    let ws = null;
    let timer = null;
    let failures = 0;
    let lastSeq = null; // null until the scorecard has been loaded

    const saved = readStored(`match:${id}`);
    if (saved) dispatch({ type: 'saved', saved });

    async function connect() {
      clearTimeout(timer);
      try {
        if (lastSeq === null) {
          const data = await loadMatch(id);
          if (stopped) return;
          lastSeq = data.lastSeq;
          dispatch({ type: 'loaded', data });
        }
      } catch {
        if (stopped) return;
        dispatch({ type: 'failed' });
        return retry();
      }
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${scheme}://${location.host}/ws?matchId=${id}&since=${lastSeq}`);
      ws.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'hello') {
          failures = 0;
          setConnection('live');
        } else if (message.type === 'ball') {
          if (message.seq > lastSeq + 1) {
            // Away so long that the server no longer keeps those balls: load the scorecard again
            lastSeq = null;
            return ws.close();
          }
          lastSeq = Math.max(lastSeq, message.seq);
          dispatch({ type: 'ball', message });
        } else dispatch({ type: message.type, message });
      };
      ws.onclose = () => !stopped && retry();
    }

    function retry() {
      setConnection('reconnecting');
      // Waits grow to 10 s, with randomness so a stadium of phones does not return at once
      const wait = Math.min(10_000, 500 * 2 ** failures) * (0.5 + Math.random() / 2);
      failures += 1;
      clearTimeout(timer);
      timer = setTimeout(connect, wait);
    }

    const online = () => {
      if (ws?.readyState === WebSocket.OPEN || ws?.readyState === WebSocket.CONNECTING) return;
      failures = 0;
      connect();
    };
    // A phone that loses signal may not notice for minutes; the browser tells us at once
    const offline = () => ws?.close();
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    connect();

    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [id, attempt]);

  // Saved after every ball, so the scorecard is there when the network is not
  useEffect(() => {
    if (match.phase !== 'ready' || !match.state || match.savedAt) return;
    const { state, lastSeq, balls, summaries } = match;
    store(`match:${id}`, { state, lastSeq, balls: balls.slice(0, 30), summaries, savedAt: Date.now() });
  }, [id, match]);

  return { ...match, connection, retry: () => setAttempt((n) => n + 1) };
}
