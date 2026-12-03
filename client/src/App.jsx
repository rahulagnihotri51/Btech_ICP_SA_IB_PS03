import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { initialState, applyKey } from '../../shared/typing.js';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:5000';
const SEND_EVERY_MS = 200;
const MAX_BATCH = 60; // server rejects bigger batches

export default function App() {
  const [name, setName] = useState('');
  const [phase, setPhase] = useState('home'); // home, waiting, countdown, racing, results
  const [racers, setRacers] = useState([]);
  const [startAt, setStartAt] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(initialState());
  const [progress, setProgress] = useState({});
  const [results, setResults] = useState([]);
  const [myId, setMyId] = useState('');
  const [error, setError] = useState('');

  const socketRef = useRef(null);
  const offsetRef = useRef(0); // server clock minus browser clock
  const startRef = useRef(0);
  const typingRef = useRef(initialState());
  const queueRef = useRef([]);
  const lastTRef = useRef(0);

  useEffect(() => {
    const socket = io(SERVER_URL);
    socketRef.current = socket;

    socket.on('connect', () => {
      setMyId(socket.id);
      setError('');
    });
    socket.on('connect_error', () => setError(`Cannot reach the server at ${SERVER_URL}`));
    socket.on('disconnect', () => {
      setError('Disconnected from the server');
      setPhase('home');
    });

    socket.on('room:state', (state) => {
      offsetRef.current = state.serverNow - Date.now();
      setRacers(state.racers);
      if (state.status === 'WAITING') setPhase('waiting');
      if (state.status === 'COUNTDOWN') {
        setStartAt(state.startAt);
        setPhase('countdown');
      }
    });

    socket.on('race:start', (race) => {
      startRef.current = race.startAt;
      typingRef.current = initialState();
      queueRef.current = [];
      lastTRef.current = 0;
      setText(race.text);
      setTyping(initialState());
      setProgress({});
      setPhase('racing');
    });

    socket.on('race:progress', (updates) => {
      setProgress((old) => {
        const next = { ...old };
        for (const update of updates) next[update.userId] = update;
        return next;
      });
    });

    socket.on('race:result', (list) => {
      setResults(list);
      setPhase('results');
    });

    return () => socket.disconnect();
  }, []);

  // Countdown display
  useEffect(() => {
    if (phase !== 'countdown') return undefined;
    const update = () => {
      const ms = startAt - (Date.now() + offsetRef.current);
      setSecondsLeft(Math.max(0, Math.ceil(ms / 1000)));
    };
    update();
    const timer = setInterval(update, 100);
    return () => clearInterval(timer);
  }, [phase, startAt]);

  // Keyboard input and sending key batches
  useEffect(() => {
    if (phase !== 'racing') return undefined;

    const onKeyDown = (event) => {
      const k = event.key;
      if (event.ctrlKey || event.metaKey || event.repeat) return;
      if (k !== 'Backspace' && k.length !== 1) return;
      event.preventDefault();
      if (typingRef.current.pos >= text.length) return;

      // Timestamps must never go backwards.
      const now = Date.now() + offsetRef.current - startRef.current;
      const t = Math.max(lastTRef.current, now, 0);
      lastTRef.current = t;

      typingRef.current = applyKey(typingRef.current, text, k);
      queueRef.current.push({ k, t });
      setTyping(typingRef.current);
    };

    const send = () => {
      if (queueRef.current.length === 0) return;
      socketRef.current.emit('race:keys', { keys: queueRef.current.splice(0, MAX_BATCH) });
    };

    window.addEventListener('keydown', onKeyDown);
    const timer = setInterval(send, SEND_EVERY_MS);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearInterval(timer);
    };
  }, [phase, text]);

  function quickRace(event) {
    event.preventDefault();
    if (!socketRef.current.connected) return;
    socketRef.current.emit('room:quick', { name });
  }

  const finished = phase === 'racing' && typing.pos >= text.length;

  return (
    <main>
      <h1>Type<span>Race</span></h1>
      {error && <p className="error">{error}</p>}

      {(phase === 'home' || phase === 'results') && (
        <form className="card join" onSubmit={quickRace}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nickname"
            maxLength={24}
            required
          />
          <button type="submit">Quick Race</button>
        </form>
      )}

      {(phase === 'waiting' || phase === 'countdown') && (
        <section className="card lobby">
          {phase === 'waiting' && <p>Waiting for players (up to 10 seconds)...</p>}
          {phase === 'countdown' && (
            <p className="count" role="timer">
              Starting in <strong>{secondsLeft}</strong>
            </p>
          )}
          <ul>
            {racers.map((r) => (
              <li key={r.userId}>{r.name}{r.userId === myId && ' (you)'}</li>
            ))}
          </ul>
        </section>
      )}

      {phase === 'racing' && (
        <>
          <p className="card text">
            {[...text].map((char, i) => {
              let style = '';
              if (i < typing.pos) style = 'done';
              else if (i === typing.pos) style = typing.hasError ? 'wrong' : 'caret';
              return <span key={i} className={style}>{char}</span>;
            })}
          </p>
          <p className={typing.hasError ? 'status error' : 'status'}>
            {finished
              ? 'Finished! Waiting for the other racers...'
              : typing.hasError
                ? 'Wrong key. Press Backspace.'
                : 'Start typing.'}
          </p>
          <section className="card">
            {racers.map((r) => {
              const p = progress[r.userId];
              return (
                <div key={r.userId} className="racer">
                  <span className="racer-name">{r.name}{r.userId === myId && ' (you)'}</span>
                  <progress value={p?.pos ?? 0} max={text.length} />
                  <span className="wpm">{p?.wpm ?? 0} WPM</span>
                </div>
              );
            })}
          </section>
        </>
      )}

      {phase === 'results' && (
        <table className="card results">
          <thead>
            <tr><th>Place</th><th>Name</th><th>Net WPM</th><th>Accuracy</th><th>Time</th><th>Status</th></tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.userId}>
                <td data-label="Place">{r.place ?? 'DNF'}</td>
                <td data-label="Name">{r.name}{r.userId === myId && ' (you)'}</td>
                <td data-label="Net WPM">{r.netWpm}</td>
                <td data-label="Accuracy">{r.acc}%</td>
                <td data-label="Time">{(r.timeMs / 1000).toFixed(1)} s</td>
                <td data-label="Status">{r.flagged ? <span className="badge" title={r.reasons.join(', ')}>Flagged: {r.reasons.join(', ')}</span> : 'OK'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
