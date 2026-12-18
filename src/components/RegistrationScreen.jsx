import { useState } from 'react';
import { ClipboardCheck, Loader2, PawPrint, RefreshCw, TerminalSquare, Trophy } from 'lucide-react';
import { generateNickname, NoAvailableNicknamesError, registerWithUniqueNickname } from '../utils/nickname';

const MAX_NAME_LENGTH = 50;
const EVENT_CODE_PATTERN = /^\d{4,8}$/;

function registrationErrorText(err) {
  if (err.status === 0) return 'Не удалось начать квест: сервер не отвечает. Попробуйте ещё раз.';
  if (err.status === 404) return 'Мероприятие с таким кодом не найдено. Проверьте код.';
  if (err.status === 403) return 'Регистрация на это мероприятие закрыта.';
  if (err.status === 400 && err.data?.event_code) return 'Введите код мероприятия: 4–8 цифр.';
  return err.message || 'Не удалось начать квест. Попробуйте ещё раз.';
}

export default function RegistrationScreen({
  notice,
  onRegister,
  eventCode,
  onEventCodeChange,
  event,
  eventLoading = false,
  eventError = '',
}) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nickname, setNickname] = useState(() => generateNickname());
  const [useOwnName, setUseOwnName] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const isOrlov = event?.quest?.key === 'orlov';
  const BrandIcon = event ? (isOrlov ? TerminalSquare : PawPrint) : ClipboardCheck;
  const cleanCode = String(eventCode || '').trim();
  const canRegister = Boolean(
    EVENT_CODE_PATTERN.test(cleanCode)
    && event?.quest?.key
    && event.is_active
    && !eventLoading
    && !eventError,
  );

  async function handleSubmit(formEvent) {
    formEvent.preventDefault();
    if (pending) return;

    if (!EVENT_CODE_PATTERN.test(cleanCode)) {
      setError('Введите код мероприятия: 4–8 цифр.');
      return;
    }
    if (eventLoading) {
      setError('Подождите, пока загрузятся данные мероприятия.');
      return;
    }
    if (!event?.quest?.key || eventError) {
      setError(eventError || 'Мероприятие с таким кодом не найдено. Проверьте код.');
      return;
    }
    if (!event.is_active) {
      setError('Регистрация на это мероприятие закрыта.');
      return;
    }

    const first = (useOwnName ? firstName : nickname.firstName).trim();
    const last = (useOwnName ? lastName : nickname.lastName).trim();

    if (!first || !last) {
      setError('Введите имя и фамилию.');
      return;
    }
    if (first.length > MAX_NAME_LENGTH || last.length > MAX_NAME_LENGTH) {
      setError(`Имя и фамилия должны содержать не более ${MAX_NAME_LENGTH} символов.`);
      return;
    }

    setError('');
    setPending(true);
    try {
      if (useOwnName) {
        await onRegister(first, last, cleanCode, false);
      } else {
        await registerWithUniqueNickname(nickname, (candidate) => (
          onRegister(candidate.firstName, candidate.lastName, cleanCode, true)
        ));
      }
    } catch (err) {
      setError(err instanceof NoAvailableNicknamesError ? err.message : registrationErrorText(err));
      setPending(false);
    }
  }

  const offlineHref = `/offline${cleanCode ? `?event=${encodeURIComponent(cleanCode)}` : ''}`;
  const leaderboardHref = `/leaderboard${cleanCode ? `?event=${encodeURIComponent(cleanCode)}` : ''}`;

  return (
    <div className="welcome-screen">
      <div className="welcome-card">
        <div className="welcome-brand">
          <div className="brand-mark"><BrandIcon size={26} /></div>
          <span className="eyebrow">{event?.title || 'Московский политехнический университет'}</span>
        </div>

        <h1>{event?.title || 'Начать квест'}</h1>
        {event?.quest?.title ? (
          <p className="welcome-lead">{event.quest.title}</p>
        ) : (
          <p className="welcome-lead">Введите код мероприятия, чтобы начать прохождение.</p>
        )}
        {event?.quest?.welcome_lead && <p>{event.quest.welcome_lead}</p>}
        {event?.quest?.welcome_text && <p>{event.quest.welcome_text}</p>}

        {notice && <p className="welcome-notice">{notice}</p>}

        <form className="welcome-form" onSubmit={handleSubmit} noValidate>
          <label className="query-part">
            <span>Код мероприятия</span>
            <input
              className="answer-input"
              value={eventCode}
              onChange={(inputEvent) => {
                onEventCodeChange(inputEvent.target.value);
                setError('');
              }}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Например, 1001"
              maxLength={8}
              disabled={pending}
            />
          </label>

          {eventLoading && <p className="event-lookup-status" role="status">Проверяем мероприятие...</p>}
          {eventError && <p className="submit-feedback is-error" role="alert">{eventError}</p>}
          {event && (
            <div className="event-preview" aria-live="polite">
              <strong>{event.title}</strong>
              <span>{event.quest?.title || 'Квест не назначен'}</span>
              {!event.is_active && <span className="event-closed-label">Регистрация закрыта</span>}
            </div>
          )}

          {!useOwnName && (
            <div className="nickname-picker">
              <span>Анонимный ник</span>
              <strong aria-live="polite" aria-atomic="true">{nickname.firstName} {nickname.lastName}</strong>
              <button
                className="ghost-action"
                type="button"
                disabled={pending}
                onClick={() => setNickname((current) => generateNickname(current))}
              >
                <RefreshCw size={18} />Другой ник
              </button>
            </div>
          )}

          {useOwnName && <>
            <label className="query-part">
              <span>Имя</span>
              <input
                className="answer-input"
                value={firstName}
                onChange={(inputEvent) => setFirstName(inputEvent.target.value)}
                autoComplete="given-name"
                maxLength={MAX_NAME_LENGTH}
                disabled={pending}
              />
            </label>
            <label className="query-part">
              <span>Фамилия</span>
              <input
                className="answer-input"
                value={lastName}
                onChange={(inputEvent) => setLastName(inputEvent.target.value)}
                autoComplete="family-name"
                maxLength={MAX_NAME_LENGTH}
                disabled={pending}
              />
            </label>
          </>}

          <small>{useOwnName ? 'Укажите имя и фамилию для отображения в рейтинге.' : 'Случайный ник будет отображаться в рейтинге.'}</small>
          <button
            className="ghost-action"
            type="button"
            disabled={pending}
            onClick={() => { setUseOwnName((current) => !current); setError(''); }}
          >
            {useOwnName ? 'Использовать анонимный ник' : 'Ввести имя и фамилию'}
          </button>

          {(error || (!canRegister && !eventError && !eventLoading && cleanCode.length >= 4)) && (
            <p className="submit-feedback is-error" role="alert">
              {error || 'Проверьте код мероприятия и доступность регистрации.'}
            </p>
          )}

          <button className="primary-action" type="submit" disabled={pending || !canRegister}>
            {pending && <Loader2 size={18} className="is-spinning" />}
            {pending ? 'Регистрируем...' : 'Начать онлайн-квест'}
          </button>
        </form>

        <div className="start-mode-actions">
          <a className="ghost-action start-offline-action" href={offlineHref}>
            <ClipboardCheck size={18} />
            Пройти офлайн по бумажному бланку
          </a>
          {EVENT_CODE_PATTERN.test(cleanCode) && event && (
            <a className="start-ranking-link" href={leaderboardHref}>
              <Trophy size={15} /> Рейтинг мероприятия
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
