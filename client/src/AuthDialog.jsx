import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** The browser's own <dialog> traps focus, closes on Escape and returns focus afterwards. */
export function AuthDialog({ onClose, onSession }) {
  const dialog = useRef(null);
  const [mode, setMode] = useState('signup');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current.showModal(), []);
  const signup = mode === 'signup';

  async function submit(event) {
    event.preventDefault();
    const { name, email, password } = Object.fromEntries(new FormData(event.target));
    setBusy(true);
    setError(null);
    try {
      onSession(await api(`/auth/${mode}`, { method: 'POST', body: signup ? { name, email, password } : { email, password } }));
      dialog.current.close();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="auth-title">
      <form onSubmit={submit}>
        <h2 id="auth-title">{signup ? 'Create your account' : 'Log in'}</h2>
        {signup && <label>Name<input name="name" required maxLength={40} autoComplete="nickname" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>
          Password
          <input name="password" type="password" required minLength={signup ? 6 : 1} autoComplete={signup ? 'new-password' : 'current-password'} />
          {signup && <small>At least 6 characters</small>}
        </label>
        <p className="error" role="alert">{error}</p>
        <button className="primary" disabled={busy}>{busy ? 'One moment' : signup ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={() => { setMode(signup ? 'login' : 'signup'); setError(null); }}>
          {signup ? 'I already have an account' : 'Create an account instead'}
        </button>
        <button type="button" className="link" onClick={() => dialog.current.close()}>Close</button>
      </form>
    </dialog>
  );
}
