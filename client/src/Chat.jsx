import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export function Chat({ matchId, match, session, onNeedLogin }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const list = useRef(null);
  const atBottom = useRef(true);

  // Follow new messages, unless the fan has scrolled up to read
  useEffect(() => {
    if (atBottom.current) list.current.scrollTop = list.current.scrollHeight;
  }, [match.chat]);

  async function send(event) {
    event.preventDefault();
    if (!session) return onNeedLogin();
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await api(`/matches/${matchId}/chat`, { method: 'POST', token: session.token, body: { text } });
      setText('');
    } catch (e) {
      setError(e.message); // the text stays, so it can be changed and sent again
    }
    setSending(false);
  }

  return (
    <div className="chat">
      <div
        className="messages"
        ref={list}
        role="log"
        aria-label="Fan chat"
        tabIndex={0}
        onScroll={({ target: t }) => (atBottom.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40)}
      >
        {match.chat.length ? (
          match.chat.map((m) => (
            <p key={m.id} className={m.userId === session?.user.id ? 'message mine' : 'message'}>
              <b>{m.name}</b> {m.text}
            </p>
          ))
        ) : (
          <p className="empty">Quiet in the stands. Say the first word.</p>
        )}
      </div>
      <p className="error" role="alert">{error}</p>
      <form className="composer" onSubmit={send}>
        <label className="visually-hidden" htmlFor="chat-text">Message</label>
        <input id="chat-text" value={text} maxLength={280} autoComplete="off" placeholder={session ? 'Message other fans' : 'Log in to chat'} onChange={(e) => setText(e.target.value)} />
        <button className="primary" disabled={sending}>{session ? 'Send' : 'Log in'}</button>
      </form>
    </div>
  );
}
