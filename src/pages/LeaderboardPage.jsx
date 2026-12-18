import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw, Trophy } from 'lucide-react';
import { getEventDetails, getEventRanking } from '../api/client';
import { formatDuration } from '../utils/format';

const POLL_INTERVAL_MS = 3000;
const EVENT_CODE_PATTERN = /^\d{4,8}$/;

function readEventCodeFromUrl() {
  const code = new URLSearchParams(window.location.search).get('event') ?? '';
  return code.replace(/\D/g, '').slice(0, 8);
}

export default function LeaderboardPage() {
  const [me, setMe] = useState(() => normalizeName(new URLSearchParams(window.location.search).get('me') ?? ''));
  const [eventCode, setEventCode] = useState(readEventCodeFromUrl);
  const [eventInput, setEventInput] = useState(readEventCodeFromUrl);
  const [eventDetails, setEventDetails] = useState(null);
  const [eventLoading, setEventLoading] = useState(false);
  const [eventError, setEventError] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [nextUpdateAt, setNextUpdateAt] = useState(null);
  const now = useNow(500);
  const myRowRef = useRef(null);
  const scrolledToMe = useRef(false);

  // Рейтинг всегда привязан к мероприятию. Без кода запрос рейтинга не выполняется.
  useEffect(() => {
    if (!EVENT_CODE_PATTERN.test(eventCode)) {
      setEventDetails(null);
      setEventLoading(false);
      setEventError('');
      setRows(null);
      setError(null);
      return undefined;
    }

    let disposed = false;
    const controller = new AbortController();
    setEventLoading(true);
    setEventError('');
    setEventDetails(null);
    setRows(null);
    setError(null);

    getEventDetails(eventCode, { signal: controller.signal })
      .then((details) => {
        if (!disposed) setEventDetails(details);
      })
      .catch((err) => {
        if (disposed || err.name === 'AbortError') return;
        setEventDetails(null);
        setEventError(err.status === 404
          ? 'Мероприятие с таким кодом не найдено. Проверьте код.'
          : err.message || 'Не удалось загрузить мероприятие.');
      })
      .finally(() => { if (!disposed) setEventLoading(false); });

    return () => {
      disposed = true;
      controller.abort();
    };
  }, [eventCode]);

  useEffect(() => {
    document.title = eventDetails?.title ? `Рейтинг — ${eventDetails.title}` : 'Рейтинг мероприятия';
  }, [eventDetails?.title]);

  useEffect(() => {
    if (!eventCode || !eventDetails) return undefined;

    let timerId = null;
    let controller = null;
    let disposed = false;

    async function refresh() {
      window.clearTimeout(timerId);
      controller?.abort();
      controller = new AbortController();
      setNextUpdateAt(null);
      try {
        const data = await getEventRanking(eventCode, { signal: controller.signal });
        if (disposed) return;
        setRows(Array.isArray(data) ? data : []);
        setError(null);
        setUpdatedAt(Date.now());
      } catch (err) {
        if (disposed || err.name === 'AbortError') return;
        setError(err);
      }
      scheduleNext();
    }

    function scheduleNext() {
      if (document.hidden || disposed) return;
      setNextUpdateAt(Date.now() + POLL_INTERVAL_MS);
      timerId = window.setTimeout(refresh, POLL_INTERVAL_MS);
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        window.clearTimeout(timerId);
        setNextUpdateAt(null);
      } else {
        refresh();
      }
    }

    refresh();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      window.clearTimeout(timerId);
      controller?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [eventCode, Boolean(eventDetails)]);

  useEffect(() => {
    if (!scrolledToMe.current && myRowRef.current) {
      scrolledToMe.current = true;
      myRowRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [rows, me]);

  const secondsLeft = nextUpdateAt
    ? Math.min(POLL_INTERVAL_MS / 1000, Math.max(0, Math.ceil((nextUpdateAt - now) / 1000)))
    : null;
  const hasRows = Array.isArray(rows) && rows.length > 0;

  function submitEventCode(event) {
    event.preventDefault();
    const code = eventInput.trim();
    if (!EVENT_CODE_PATTERN.test(code)) {
      setEventError('Введите код мероприятия: от 4 до 8 цифр.');
      return;
    }
    const params = new URLSearchParams(window.location.search);
    params.set('event', code);
    window.history.replaceState({}, '', `/leaderboard?${params.toString()}`);
    setMe(normalizeName(params.get('me') ?? ''));
    setEventError('');
    setRows(null);
    setError(null);
    setUpdatedAt(null);
    scrolledToMe.current = false;
    setEventCode(code);
  }

  return (
    <main className="leaderboard-shell" style={{ '--accent': '#29f0c8', '--accent-rgb': '41, 240, 200' }}>
      <div className="scanlines" aria-hidden="true" />
      <div className="leaderboard-page">
        <header className="leaderboard-header">
          <a className="ghost-action leaderboard-back" href="/">
            <ArrowLeft size={16} /> На главную
          </a>
          <div className="leaderboard-title">
            <div className="brand-mark"><Trophy size={23} /></div>
            <div>
              <h1>Рейтинг мероприятия</h1>
              <span className="eyebrow">
                {eventDetails ? `${eventDetails.title} · ${eventDetails.quest?.title || 'Квест'}` : 'Введите код мероприятия'}
              </span>
            </div>
          </div>
          {eventDetails && <div className="leaderboard-status" aria-live="polite">
            <span>
              <RefreshCw size={14} className={secondsLeft === null ? 'is-spinning' : ''} />
              {secondsLeft === null ? 'Обновление...' : `Обновление через ${secondsLeft} с`}
            </span>
            {updatedAt && <span>обновлено {formatClock(updatedAt)}</span>}
            <div className="leaderboard-countdown" aria-hidden="true">
              {nextUpdateAt && <span key={nextUpdateAt} style={{ animationDuration: `${POLL_INTERVAL_MS}ms` }} />}
            </div>
          </div>}
        </header>

        <form className="leaderboard-event-form" onSubmit={submitEventCode}>
          <label htmlFor="leaderboard-event-code">Код мероприятия</label>
          <div className="leaderboard-event-controls">
            <input
              id="leaderboard-event-code"
              className="answer-input"
              value={eventInput}
              onChange={(event) => setEventInput(event.target.value.replace(/\D/g, '').slice(0, 8))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Например, 1001"
              maxLength={8}
            />
            <button className="primary-action" type="submit" disabled={!EVENT_CODE_PATTERN.test(eventInput.trim())}>
              Показать рейтинг
            </button>
          </div>
        </form>

        {eventError && <div className="leaderboard-error" role="status"><AlertTriangle size={16} />{eventError}</div>}
        {error && <div className="leaderboard-error" role="status">
          <AlertTriangle size={16} />
          {updatedAt
            ? `Не удалось обновить рейтинг. Показаны данные на ${formatClock(updatedAt)}, повторим автоматически.`
            : 'Не удалось загрузить рейтинг. Повторим автоматически.'}
        </div>}

        {!eventCode && <p className="leaderboard-empty">Введите код мероприятия, чтобы увидеть его участников.</p>}
        {eventCode && eventLoading && <p className="leaderboard-empty">Загружаем мероприятие...</p>}
        {eventCode && !eventLoading && eventDetails && rows === null && !error && (
          <p className="leaderboard-empty">Загружаем рейтинг...</p>
        )}
        {eventCode && !eventLoading && eventDetails && Array.isArray(rows) && rows.length === 0 && (
          <p className="leaderboard-empty">В этом мероприятии пока нет завершивших квест участников.</p>
        )}

        {hasRows && <div className="leaderboard-table">
          <table>
            <thead>
              <tr>
                <th>Место</th><th>Участник</th><th>Баллы</th><th>Решено</th><th>Попыток</th><th>Время</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const fullName = `${row.first_name} ${row.last_name}`.trim();
                const isMe = me !== '' && normalizeName(fullName) === me;
                return (
                  <tr
                    key={`${row.place}-${fullName}`}
                    ref={isMe ? myRowRef : undefined}
                    className={`${row.place <= 3 ? `is-top is-top-${row.place}` : ''} ${isMe ? 'is-me' : ''}`}
                  >
                    <td data-label="Место"><b className="place-badge">{row.place}</b></td>
                    <td data-label="Участник" className="leaderboard-name">{fullName}{isMe && <em>Это вы</em>}</td>
                    <td data-label="Баллы" className="leaderboard-score">{row.score}</td>
                    <td data-label="Решено">{row.solved_tasks}</td>
                    <td data-label="Попыток">{row.attempts_count}</td>
                    <td data-label="Время">{formatDuration(row.time_seconds)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
      </div>
    </main>
  );
}

function useNow(stepMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(id);
  }, [stepMs]);
  return now;
}

function normalizeName(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString('ru-RU');
}
