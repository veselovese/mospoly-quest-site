import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Loader2,
  Send,
  PawPrint,
  UserRound,
} from 'lucide-react';
import {
  getOfflineParticipant,
  getTasks,
  registerOfflineParticipant,
  startOfflineParticipant,
  submitOfflineAnswers,
} from '../api/client';
import { clearOfflineSession, loadOfflineSession, saveOfflineSession } from '../session/offlineSession';

const EVENT_CODE_PATTERN = /^\d{4,8}$/;
const NAME_MAX_LENGTH = 50;

function formatDuration(value) {
  const seconds = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function getErrorMessage(error, fallback) {
  if (!error) return fallback;
  const data = error.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data === 'object' && data) {
    const field = ['event_code', 'first_name', 'last_name', 'middle_name', 'answers'].find((key) => data[key]);
    if (field) {
      const value = data[field];
      return Array.isArray(value) ? String(value[0]) : String(value);
    }
  }
  if (error.status === 0) return 'Нет связи с сервером. Проверьте подключение и повторите попытку.';
  if (error.status === 404) return 'Мероприятие не найдено. Проверьте код мероприятия.';
  if (error.status === 403) return 'Регистрация или действие для этого мероприятия недоступны.';
  if (error.status === 409) return data?.detail || 'Это действие сейчас недоступно.';
  return error.message || fallback;
}

function readEventCodeFromUrl() {
  const code = new URLSearchParams(window.location.search).get('event') ?? '';
  return code.replace(/\D/g, '').slice(0, 8);
}

function loadSessionForRequestedEvent() {
  const saved = loadOfflineSession();
  const requestedCode = readEventCodeFromUrl();
  if (saved && requestedCode && String(saved.eventCode) !== requestedCode) {
    clearOfflineSession();
    return null;
  }
  return saved;
}

function makeParticipantName(participant) {
  // Сервер возвращает snake_case, а localStorage хранит camelCase.
  const lastName = participant?.lastName ?? participant?.last_name;
  const firstName = participant?.firstName ?? participant?.first_name;
  const middleName = participant?.middleName ?? participant?.middle_name;
  return [lastName, firstName, middleName]
    .filter((part) => typeof part === 'string' && part.trim())
    .join(' ');
}

const TASK_ANSWER_FIELDS = {
  binary: {
    label: 'Код замка',
    helper: 'Перепишите шесть цифр из клеток задания 1.',
    inputMode: 'numeric',
  },
  complement: {
    label: 'Восстановите вторую цепь',
    helper: 'Введите последовательность из букв A, T, G и C.',
    inputMode: 'text',
  },
  codon: {
    label: 'Слово-метка',
    helper: 'Введите слово, полученное по таблице кодонов.',
    inputMode: 'text',
  },
  probability: {
    label: 'Вероятность рождения светлого детёныша',
    helper: 'Введите только вероятность в процентах. Решётку Пеннета переписывать не нужно.',
    inputMode: 'decimal',
    suffix: '%',
  },
  paternity: {
    label: 'Отец детёныша',
    helper: 'Введите имя животного, которое является отцом детёныша.',
    inputMode: 'text',
  },
  mutation: {
    label: 'Позиции мутаций',
    helper: 'Укажите номера позиций. Числа можно разделять запятыми, пробелами или тире.',
    inputMode: 'text',
  },
  assembly: {
    label: 'Порядок фрагментов',
    helper: 'Введите пять букв фрагментов в правильном порядке.',
    inputMode: 'text',
  },
};

function getTaskAnswerField(task) {
  return TASK_ANSWER_FIELDS[task.task_type] ?? {
    label: 'Ответ',
    placeholder: 'Введите ответ с бланка',
    helper: 'Перепишите ответ в том формате, в котором он указан на бланке.',
    inputMode: 'text',
  };
}

function IdentityPanel({ session, compact = false, showCode = true }) {
  const name = makeParticipantName(session);
  return (
    <div className={`offline-identity ${compact ? 'is-compact' : ''}`}>
      <div className="offline-identity-person">
        <UserRound size={18} aria-hidden="true" />
        <div>
          <span>Участник</span>
          <strong>{name}</strong>
        </div>
      </div>
      {showCode && <div className="offline-identity-code">
        <span>Идентификатор на бланке</span>
        <strong>{session.participantCode}</strong>
      </div>}
    </div>
  );
}

function OfflinePage() {
  const [offline, setOffline] = useState(loadSessionForRequestedEvent);
  const offlineRef = useRef(offline);
  const [eventCode, setEventCode] = useState(() => readEventCodeFromUrl());
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [pending, setPending] = useState(false);
  const [restoring, setRestoring] = useState(() => Boolean(offline?.token));
  const [pageError, setPageError] = useState('');
  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const timerDeadlineRef = useRef(null);
  const timeoutCheckRef = useRef(false);

  const stage = offline?.stage ?? 'registration';
  const timerVisible = stage === 'timer' || stage === 'answers';
  const eventTitle = offline?.eventTitle || '';

  const updateOffline = useCallback((change) => {
    const current = offlineRef.current;
    const next = typeof change === 'function' ? change(current) : change;
    offlineRef.current = next;
    setOffline(next);
    const saved = saveOfflineSession(next);
    setStorageWarning(!saved);
  }, []);

  const syncClock = useCallback((payload) => {
    if (payload?.state === 'running' && typeof payload.remaining_seconds === 'number' && Number.isFinite(payload.remaining_seconds)) {
      const serverNow = Date.parse(payload.server_time);
      const serverDeadline = Date.parse(payload.deadline_at);
      const exactRemainingMs = Number.isFinite(serverNow) && Number.isFinite(serverDeadline)
        ? Math.max(0, serverDeadline - serverNow)
        : Math.max(0, payload.remaining_seconds * 1000);
      timerDeadlineRef.current = performance.now() + exactRemainingMs;
      timeoutCheckRef.current = false;
      setRemainingSeconds(Math.ceil(exactRemainingMs / 1000));
    } else if (payload?.state === 'waiting_start') {
      timerDeadlineRef.current = null;
      setRemainingSeconds(null);
    } else {
      timerDeadlineRef.current = null;
      setRemainingSeconds(0);
    }
  }, []);

  const applyServerState = useCallback((payload) => {
    syncClock(payload);
    updateOffline((current) => {
      if (!current) return current;
      let nextStage = current.stage;
      let nextToken = current.token;
      if (payload.state === 'waiting_start') nextStage = 'identity';
      else if (payload.state === 'running') {
        nextStage = current.stage === 'answers' ? 'answers' : 'timer';
      } else if (payload.state === 'timeout') {
        nextStage = 'expired';
        nextToken = null;
      } else if (payload.state === 'finished') {
        nextStage = payload.finish_reason === 'timeout' ? 'expired' : 'submitted';
        // Если отправка прошла на сервере, но браузер закрылся до получения ответа,
        // оставляем токен на один идемпотентный запрос для восстановления результата.
        nextToken = payload.finish_reason === 'timeout' || current.result ? null : current.token;
      }

      return {
        ...current,
        token: nextToken,
        stage: nextStage,
        state: payload.state,
        participantId: String(payload.participant_id ?? current.participantId),
        participantCode: payload.participant_code ?? current.participantCode,
        firstName: payload.first_name ?? current.firstName,
        lastName: payload.last_name ?? current.lastName,
        middleName: payload.middle_name ?? current.middleName,
        eventCode: String(payload.event_code ?? current.eventCode),
        eventTitle: payload.event_title ?? current.eventTitle,
        startedAt: payload.started_at ?? current.startedAt,
        deadlineAt: payload.deadline_at ?? current.deadlineAt,
        timeLimitSeconds: payload.time_limit_seconds ?? current.timeLimitSeconds,
        finishReason: payload.finish_reason ?? current.finishReason,
      };
    });
  }, [syncClock, updateOffline]);

  const refreshStatus = useCallback(async () => {
    const current = offlineRef.current;
    if (!current?.token) return null;
    const payload = await getOfflineParticipant(current.token);
    applyServerState(payload);
    return payload;
  }, [applyServerState]);

  // Восстанавливаем незавершённую сессию из localStorage, сверяя её с сервером.
  useEffect(() => {
    if (!offline?.token) {
      setRestoring(false);
      return undefined;
    }

    let disposed = false;
    setRestoring(true);
    getOfflineParticipant(offline.token)
      .then((payload) => {
        if (!disposed) applyServerState(payload);
      })
      .catch((error) => {
        if (disposed) return;
        if (error.status === 401 || error.status === 403) {
          clearOfflineSession();
          offlineRef.current = null;
          setOffline(null);
          setPageError('Сессия участника больше не найдена. Зарегистрируйтесь заново.');
        } else {
          setPageError(getErrorMessage(error, 'Не удалось восстановить сессию.'));
        }
      })
      .finally(() => {
        if (!disposed) setRestoring(false);
      });

    return () => { disposed = true; };
    // Восстановление выполняется для токена, загруженного при открытии или регистрации.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline?.token]);

  // Пока идёт квест, регулярно сверяем таймер с сервером, а после возврата во вкладку делаем это сразу.
  useEffect(() => {
    if (!offline?.token || !timerVisible) return undefined;
    let disposed = false;
    const refresh = async () => {
      try {
        const payload = await getOfflineParticipant(offline.token);
        if (!disposed) applyServerState(payload);
      } catch (error) {
        if (!disposed && error.status === 401) {
          setPageError('Не удалось подтвердить сессию на сервере.');
        }
      }
    };
    const intervalId = window.setInterval(refresh, 12000);
    const onVisibility = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [offline?.token, timerVisible, applyServerState]);

  // Для отображения используем монотонные часы браузера, но стартовую точку регулярно сверяем с сервером.
  useEffect(() => {
    if (!timerVisible || !offline?.token) return undefined;
    const intervalId = window.setInterval(() => {
      if (timerDeadlineRef.current === null) return;
      const next = Math.max(0, Math.ceil((timerDeadlineRef.current - performance.now()) / 1000));
      setRemainingSeconds(next);
      if (next === 0 && !timeoutCheckRef.current) {
        timeoutCheckRef.current = true;
        refreshStatus().catch((error) => setPageError(getErrorMessage(error, 'Не удалось проверить окончание времени.')));
      }
    }, 250);
    return () => window.clearInterval(intervalId);
  }, [timerVisible, offline?.token, refreshStatus]);

  // Запрашиваем задания только при переходе к форме ответов. Текст ответов хранится локально до успешной отправки.
  useEffect(() => {
    if (stage !== 'answers' || !offline?.token || tasksLoaded) return undefined;
    let disposed = false;
    setTasksLoading(true);
    getTasks(offline.token)
      .then((data) => {
        if (!disposed) {
          const orderedTasks = Array.isArray(data) ? [...data].sort((a, b) => a.order - b.order) : [];
          setTasks(orderedTasks);
          // Сохраняем пустые ответы тоже: после потери HTTP-ответа можно запросить
          // уже зафиксированный сервером итог повторным идемпотентным вызовом.
          updateOffline((current) => ({
            ...current,
            answers: {
              ...Object.fromEntries(orderedTasks.map((task) => [task.id, ''])),
              ...(current?.answers || {}),
            },
          }));
          setTasksLoaded(true);
        }
      })
      .catch((error) => {
        if (disposed) return;
        if (error.status === 409 && error.data?.code === 'time_expired') {
          refreshStatus().catch(() => {});
        } else {
          setPageError(getErrorMessage(error, 'Не удалось загрузить список заданий.'));
        }
      })
      .finally(() => { if (!disposed) { setTasksLoading(false); setTasksLoaded(true); } });
    return () => { disposed = true; };
  }, [stage, offline?.token, tasksLoaded, refreshStatus, updateOffline]);

  async function handleRegister(event) {
    event.preventDefault();
    if (pending) return;
    const cleanCode = eventCode.trim();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanMiddle = middleName.trim();

    if (!EVENT_CODE_PATTERN.test(cleanCode)) {
      setPageError('Введите код мероприятия: от 4 до 8 цифр.');
      return;
    }
    if (!cleanFirst || !cleanLast) {
      setPageError('Укажите имя и фамилию. Отчество можно не заполнять.');
      return;
    }
    if ([cleanFirst, cleanLast, cleanMiddle].some((value) => value.length > NAME_MAX_LENGTH)) {
      setPageError(`Каждое поле ФИО должно содержать не более ${NAME_MAX_LENGTH} символов.`);
      return;
    }

    setPending(true);
    setPageError('');
    try {
      const response = await registerOfflineParticipant({
        firstName: cleanFirst,
        lastName: cleanLast,
        middleName: cleanMiddle,
        eventCode: cleanCode,
      });
      const next = {
        token: response.token,
        participantId: String(response.participant_id),
        participantCode: response.participant_code,
        firstName: response.first_name,
        lastName: response.last_name,
        middleName: response.middle_name || '',
        eventCode: String(response.event_code),
        eventTitle: response.event_title || '',
        quest: response.quest || null,
        timeLimitSeconds: response.time_limit_seconds,
        startedAt: null,
        deadlineAt: null,
        state: response.state || 'waiting_start',
        stage: 'identity',
        answers: {},
        result: null,
      };
      updateOffline(next);
      setEventCode(cleanCode);
      setFirstName('');
      setLastName('');
      setMiddleName('');
    } catch (error) {
      setPageError(getErrorMessage(error, 'Не удалось зарегистрировать участника.'));
    } finally {
      setPending(false);
    }
  }

  async function handleStart() {
    if (!offline?.token || pending) return;
    setPending(true);
    setPageError('');
    try {
      const response = await startOfflineParticipant(offline.token);
      syncClock(response);
      updateOffline((current) => ({
        ...current,
        stage: 'timer',
        state: response.state,
        startedAt: response.started_at,
        deadlineAt: response.deadline_at,
        timeLimitSeconds: response.time_limit_seconds,
      }));
    } catch (error) {
      if (error.status === 409) {
        refreshStatus().catch(() => {});
      }
      setPageError(getErrorMessage(error, 'Не удалось запустить таймер.'));
    } finally {
      setPending(false);
    }
  }

  function changeAnswer(taskId, value) {
    updateOffline((current) => ({
      ...current,
      answers: { ...(current?.answers || {}), [taskId]: value },
    }));
  }

  async function handleSubmitAnswers() {
    if (!offline?.token || pending || remainingSeconds === null || remainingSeconds === 0 || tasks.length === 0) return;
    setPending(true);
    setPageError('');
    try {
      const payload = tasks.map((task) => ({
        task_id: task.id,
        answer: offline.answers?.[task.id] ?? '',
      }));
      const result = await submitOfflineAnswers(offline.token, payload);
      updateOffline((current) => ({
        ...current,
        token: null,
        stage: 'submitted',
        state: 'finished',
        finishReason: result.summary?.finish_reason || 'submitted',
        result,
      }));
      timerDeadlineRef.current = null;
      setRemainingSeconds(0);
      setConfirmSubmit(false);
    } catch (error) {
      if (error.status === 409 && error.data?.code === 'time_expired') {
        refreshStatus().catch(() => {});
      } else if (error.status === 409 && error.data?.code === 'participant_finished') {
        refreshStatus().catch(() => {});
      }
      setPageError(getErrorMessage(error, 'Не удалось отправить ответы. Черновик сохранён, повторите отправку.'));
    } finally {
      setPending(false);
    }
  }

  // Если сервер уже сохранил отправку, а вкладка закрылась до получения ответа,
  // повторяем пакет. Бэкенд возвращает сохранённые результаты без создания новых попыток.
  useEffect(() => {
    if (stage !== 'submitted' || !offline?.token || offline.result) return undefined;
    let disposed = false;
    const answers = Object.entries(offline.answers || {})
      .map(([taskId, answer]) => ({ task_id: Number(taskId), answer: String(answer ?? '') }))
      .filter((item) => Number.isInteger(item.task_id) && item.task_id > 0);
    submitOfflineAnswers(offline.token, answers.length ? answers : [{ task_id: 1, answer: '' }])
      .then((result) => {
        if (!disposed) updateOffline((current) => ({ ...current, token: null, result }));
      })
      .catch((error) => {
        if (!disposed) setPageError(getErrorMessage(error, 'Не удалось загрузить сохранённый результат.'));
      });
    return () => { disposed = true; };
  }, [stage, offline?.token, offline?.result, offline?.answers, updateOffline]);

  function startNewParticipant() {
    clearOfflineSession();
    offlineRef.current = null;
    setOffline(null);
    setTasks([]);
    setTasksLoaded(false);
    setRemainingSeconds(null);
    setPageError('');
    setConfirmSubmit(false);
    setEventCode(offline?.eventCode || eventCode || readEventCodeFromUrl());
  }

  if (restoring) {
    return (
      <OfflineShell>
        <div className="stage-status"><Loader2 size={22} className="is-spinning" />Восстанавливаем вашу сессию...</div>
      </OfflineShell>
    );
  }

  return (
    <OfflineShell>
      <section className="welcome-screen offline-screen">
        <a className="offline-back-link" href="/"><ArrowLeft size={16} /> На главную</a>
        <div className="welcome-card offline-card">
          <div className="welcome-brand">
            <div className="brand-mark"><ClipboardCheck size={25} /></div>
            <span className="eyebrow">Офлайн-квест · бумажный бланк</span>
          </div>

          {!offline && <>
            <h1>Регистрация</h1>
            <p className="welcome-lead">Введите данные участника перед началом офлайн-квеста.</p>
            <p>После регистрации вы получите уникальный идентификатор. Перепишите его на бумажный бланк — время начнётся только после подтверждения.</p>
            <form className="welcome-form" onSubmit={handleRegister} noValidate>
              <label className="query-part">
                <span>Код мероприятия</span>
                <input className="answer-input" value={eventCode} onChange={(e) => setEventCode(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="off" placeholder="Например, 6479" maxLength={8} disabled={pending} />
              </label>
              <label className="query-part">
                <span>Фамилия</span>
                <input className="answer-input" value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" maxLength={NAME_MAX_LENGTH} disabled={pending} required />
              </label>
              <label className="query-part">
                <span>Имя</span>
                <input className="answer-input" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" maxLength={NAME_MAX_LENGTH} disabled={pending} required />
              </label>
              <label className="query-part">
                <span>Отчество <small>(необязательно)</small></span>
                <input className="answer-input" value={middleName} onChange={(e) => setMiddleName(e.target.value)} autoComplete="additional-name" maxLength={NAME_MAX_LENGTH} disabled={pending} />
              </label>
              {pageError && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
              <button className="primary-action" type="submit" disabled={pending}>
                {pending ? <Loader2 size={18} className="is-spinning" /> : <UserRound size={18} />}
                {pending ? 'Регистрируем...' : 'Зарегистрироваться'}
              </button>
            </form>
            <a className="ghost-action offline-mode-switch" href={eventCode ? `/?event=${encodeURIComponent(eventCode)}` : '/'}>
              <PawPrint size={17} /> Перейти к онлайн-квесту
            </a>
          </>}

          {offline && stage === 'identity' && <>
            <h1>Запишите код на бланк</h1>
            <p className="welcome-lead">Регистрация завершена. Проверьте ФИО и перепишите идентификатор на распечатку.</p>
            {eventTitle && <p className="offline-event-title">{eventTitle}</p>}
            <IdentityPanel session={offline} showCode={false} />
            <div className="offline-code-card">
              <span>ВАШ ИДЕНТИФИКАТОР</span>
              <strong>{offline.participantCode}</strong>
              <small>Запишите этот код на бумажный бланк без ошибок.</small>
            </div>
            <p>Отсчёт времени начнётся только после нажатия кнопки ниже.</p>
            {pageError && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
            <button className="primary-action" type="button" onClick={handleStart} disabled={pending}>
              {pending ? <Loader2 size={18} className="is-spinning" /> : <CheckCircle2 size={18} />}
              {pending ? 'Запускаем таймер...' : 'Я записал идентификатор — начать квест'}
            </button>
          </>}

          {offline && timerVisible && <>
            <h1>{stage === 'timer' ? 'Время на решение' : 'Ввод ответов'}</h1>
            <IdentityPanel session={offline} compact />
            <div className={`offline-timer ${remainingSeconds !== null && remainingSeconds <= 60 ? 'is-warning' : ''}`} aria-live="off">
              <span><Clock3 size={17} /> Осталось времени</span>
              <strong>{remainingSeconds === null ? '--:--' : formatDuration(remainingSeconds)}</strong>
            </div>
            {eventTitle && <p className="offline-event-title">{eventTitle}</p>}

            {stage === 'timer' && <>
              <p className="welcome-lead">Решайте задания на бумаге. Когда закончите, переходите к вводу ответов.</p>
              <p>Таймер общий: при переходе к ответам оставшееся время не изменится и продолжит отсчитываться.</p>
              {pageError && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
              {remainingSeconds === null && <button className="ghost-action" type="button" onClick={() => refreshStatus().catch((error) => setPageError(getErrorMessage(error, 'Не удалось проверить сессию.')))}>Проверить соединение и таймер</button>}
              <button className="primary-action" type="button" onClick={() => updateOffline((current) => ({ ...current, stage: 'answers' }))} disabled={remainingSeconds === 0}>
                Перейти к вводу ответов <ArrowLeft size={17} className="offline-arrow-forward" />
              </button>
            </>}

            {stage === 'answers' && <>
              <p className="welcome-lead">Перепишите ответы с бумажного бланка в соответствующие поля.</p>
              {tasksLoading && <div className="offline-loading"><Loader2 size={20} className="is-spinning" />Загружаем задания...</div>}
              {!tasksLoading && tasks.length === 0 && <div className="offline-task-load-error"><p className="submit-feedback is-error">Список заданий не получен. Проверьте соединение и повторите загрузку.</p><button className="ghost-action" type="button" onClick={() => { setPageError(''); setTasksLoaded(false); }}>Повторить загрузку</button></div>}
              {!tasksLoading && tasks.length > 0 && <form className="offline-answers-form" onSubmit={(event) => { event.preventDefault(); setConfirmSubmit(true); }}>
                {tasks.map((task, index) => {
                  const field = getTaskAnswerField(task);
                  return (
                    <label className="offline-task-card" key={task.id}>
                      <span className="offline-task-heading">
                        <strong>{index + 1}. {task.title}</strong>
                        <small>{task.points} {task.points === 1 ? 'балл' : task.points >= 2 && task.points <= 4 ? 'балла' : 'баллов'}</small>
                      </span>
                      <span className="offline-answer-label">{field.label}</span>
                      <span className={`offline-answer-control ${field.suffix ? 'has-suffix' : ''}`}>
                        <input
                          className="answer-input offline-answer-input"
                          type="text"
                          inputMode={field.inputMode || 'text'}
                          value={offline.answers?.[task.id] ?? ''}
                          onChange={(event) => changeAnswer(task.id, event.target.value)}
                          placeholder={field.placeholder}
                          autoComplete="off"
                          spellCheck="false"
                          autoCapitalize="off"
                          autoCorrect="off"
                          disabled={pending || remainingSeconds === 0}
                          aria-label={`Ответ на задание ${index + 1}: ${field.label}`}
                        />
                        {field.suffix && <span className="offline-answer-suffix">{field.suffix}</span>}
                      </span>
                      {field.helper && <small className="offline-answer-help">{field.helper}</small>}
                    </label>
                  );
                })}
                {pageError && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
                {!confirmSubmit ? (
                  <button className="primary-action" type="submit" disabled={pending || remainingSeconds === null || remainingSeconds === 0}>
                    <Send size={17} /> Отправить все ответы
                  </button>
                ) : (
                  <div className="offline-confirm-submit">
                    <strong>Отправить ответы?</strong>
                    <p>После отправки изменить ответы будет нельзя. Пустые поля будут засчитаны как пропущенные.</p>
                    <div className="offline-confirm-actions">
                      <button className="ghost-action" type="button" onClick={() => setConfirmSubmit(false)} disabled={pending}>Вернуться к ответам</button>
                      <button className="primary-action" type="button" onClick={handleSubmitAnswers} disabled={pending || remainingSeconds === null || remainingSeconds === 0}>
                        {pending ? <Loader2 size={18} className="is-spinning" /> : <Send size={17} />}
                        {pending ? 'Отправляем...' : 'Подтвердить отправку'}
                      </button>
                    </div>
                  </div>
                )}
              </form>}
            </>}
          </>}

          {offline && stage === 'expired' && <>
            <h1>Время вышло</h1>
            <IdentityPanel session={offline} compact />
            <div className="offline-result-status is-warning"><Clock3 size={23} /><strong>Время на прохождение закончилось.</strong></div>
            <p>Сервер закрыл приём ответов по окончании установленного времени.</p>
            <button className="primary-action" type="button" onClick={startNewParticipant}>Вернуться к регистрации</button>
          </>}

          {offline && stage === 'submitted' && <>
            <h1>Ответы отправлены</h1>
            <IdentityPanel session={offline} compact />
            <div className="offline-result-status"><CheckCircle2 size={23} /><strong>Ваши ответы сохранены.</strong></div>
            {offline.result?.summary && <div className="finish-stats offline-finish-stats">
              <div><dt>Баллы</dt><dd>{offline.result.summary.score ?? 0}</dd></div>
              <div><dt>Решено</dt><dd>{offline.result.summary.solved_tasks ?? 0}</dd></div>
              <div><dt>Попыток</dt><dd>{offline.result.summary.attempts_count ?? 0}</dd></div>
              <div><dt>Время</dt><dd>{formatDuration(offline.result.summary.time_seconds)}</dd></div>
            </div>}
            {Array.isArray(offline.result?.results) && <div className="offline-result-list">
              {offline.result.results.map((result, index) => (
                <div key={result.task_id}>
                  <span>Задание {index + 1}</span>
                  <strong className={result.correct ? 'is-correct' : 'is-incorrect'}>{result.correct ? 'Верно' : 'Не засчитано'}</strong>
                  <small>{result.points_earned} балл.</small>
                </div>
              ))}
            </div>}
            {pageError && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
            {offline.token && <button className="ghost-action" type="button" onClick={() => {
              const answers = Object.entries(offline.answers || {}).map(([taskId, answer]) => ({ task_id: Number(taskId), answer: String(answer ?? '') }));
              submitOfflineAnswers(offline.token, answers.length ? answers : [{ task_id: 1, answer: '' }])
                .then((result) => updateOffline((current) => ({ ...current, token: null, result })))
                .catch((error) => setPageError(getErrorMessage(error, 'Не удалось загрузить сохранённый результат.')));
            }}>Повторить получение результата</button>}
            <p>Можете закрыть эту страницу. Результат сохранён на сервере.</p>
            <button className="primary-action" type="button" onClick={startNewParticipant}>Зарегистрировать следующего участника</button>
          </>}

          {pageError && !offline && <p className="submit-feedback is-error" role="alert"><AlertCircle size={16} />{pageError}</p>}
          {storageWarning && <p className="offline-storage-warning" role="status">Браузер не разрешил сохранить сессию. Не закрывайте и не обновляйте страницу до завершения.</p>}
        </div>
        <div className="offline-page-footer">
          <a href={offline?.eventCode ? `/leaderboard?event=${encodeURIComponent(offline.eventCode)}` : "/leaderboard"}>Посмотреть рейтинг мероприятия</a>
          <span>Офлайн-квест · бумажный бланк</span>
        </div>
      </section>
    </OfflineShell>
  );
}

function OfflineShell({ children }) {
  return (
    <main className="screen-shell offline-shell" style={{ '--accent': '#29f0c8', '--accent-rgb': '41, 240, 200' }}>
      <div className="scanlines" aria-hidden="true" />
      {children}
    </main>
  );
}

export default OfflinePage;
