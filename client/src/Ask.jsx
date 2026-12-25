import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const EXAMPLES = ['Who is the top scorer?', 'What is the required run rate?', 'Who has the most wickets?', 'How many sixes so far?'];
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;

export function Ask({ matchId, session }) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const recognition = useRef(null);
  useEffect(() => () => recognition.current?.abort(), []);

  async function ask(text, spoken = false) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { answer, grounded } = await api(`/matches/${matchId}/ask`, { method: 'POST', token: session?.token, body: { question: text } });
      setLog((l) => [{ id: Date.now(), question: text, answer, grounded }, ...l].slice(0, 20));
      setQuestion('');
      if (spoken && window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(answer)); // asked aloud, answered aloud
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  function listen() {
    if (listening) return recognition.current.stop();
    const r = new Recognition();
    recognition.current = r;
    r.lang = 'en-IN';
    r.onresult = (event) => {
      const text = event.results[0][0].transcript;
      setQuestion(text);
      ask(text, true);
    };
    r.onerror = ({ error: reason }) => {
      if (reason === 'aborted') return;
      setError(reason === 'not-allowed' ? 'Allow the microphone in your browser to ask by voice.' : 'Did not catch that. Try again or type it.');
    };
    r.onend = () => setListening(false);
    setError(null);
    setListening(true);
    r.start();
  }

  return (
    <div className="ask">
      <h2>Ask the match</h2>
      <p className="hint">Answers come only from this match's scorecard.</p>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <label className="visually-hidden" htmlFor="question">Your question</label>
        <input id="question" value={question} maxLength={200} autoComplete="off" placeholder="Who is the top scorer?" onChange={(e) => setQuestion(e.target.value)} />
        {Recognition && (
          <button type="button" className="secondary" aria-pressed={listening} onClick={listen}>{listening ? 'Listening' : 'Speak'}</button>
        )}
        <button className="primary" disabled={busy}>{busy ? 'Asking' : 'Ask'}</button>
      </form>
      <p className="error" role="alert">{error}</p>
      <div className="examples">
        {EXAMPLES.map((q) => <button key={q} className="secondary" disabled={busy} onClick={() => ask(q)}>{q}</button>)}
      </div>
      <div aria-live="polite">
        {log.map((item) => (
          <div key={item.id} className={item.grounded ? 'answer' : 'answer refused'}>
            <p className="hint">{item.question}</p>
            <p>{item.answer}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
