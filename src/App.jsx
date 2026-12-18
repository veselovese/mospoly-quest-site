import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock3,
  Globe2,
  Loader2,
  LogOut,
  Menu,
  PawPrint,
  RotateCcw,
  TerminalSquare,
  Trophy,
  X,
} from 'lucide-react';
import { getEventDetails } from './api/client';
import { useQuestSession } from './hooks/useQuestSession';
import { useOnlineTimer } from './hooks/useOnlineTimer.js';
import { getFallbackQuestConfig, normalizeQuestKey, QUEST_REGISTRY } from './quest/questRegistry';
import ChallengeFrame from './components/ChallengeFrame';
import ConfirmModal from './components/ConfirmModal';
import FinishScreen from './components/FinishScreen';
import RegistrationScreen from './components/RegistrationScreen';
import QuestContentProtection from './components/QuestContentProtection';
import StoryInterlude from './components/StoryInterlude';
import { getUnlockedTasks } from './session/taskNavigation.js';
import { formatDuration, plural } from './utils/format';
import { isCompletionStorageKey, readCompletion } from './session/completionStore';
import { shouldShowCompletionScreen } from './utils/registrationFlow';

const DEFAULT_ACCENT = { accent: '#29f0c8', accentRgb: '41, 240, 200' };
const MOCK_QUEST_KEY = import.meta.env.VITE_MOCK_QUEST === 'orlov' ? 'orlov' : 'zoo';
const EVENT_CODE_PATTERN = /^\d{4,8}$/;

function readEventCodeFromUrl() {
  const code = new URLSearchParams(window.location.search).get('event') ?? '';
  return code.replace(/\D/g, '').slice(0, 8);
}

export default function App() {
  const { session, ...state } = useQuestSession();
  const [summary, setSummary] = useState(null);
  const [notice, setNotice] = useState('');
  const [finishError, setFinishError] = useState('');
  const [finishPending, setFinishPending] = useState(false);
  const finishInFlight = useRef(null);
  const [eventCode, setEventCode] = useState(readEventCodeFromUrl);
  const [eventLookup, setEventLookup] = useState({ code: '', loading: false, details: null, error: '' });
  // Сохранённый результат показываем только после явного нажатия
  // «Начать онлайн-квест», а не сразу после ввода четвёртой цифры кода.
  const [startRequested, setStartRequested] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [, refreshCompletion] = useState(0);

  // На главной странице всегда показываем стартовый экран. Старую сессию
  // восстанавливаем только при переходе по ссылке с тем же кодом мероприятия.
  useEffect(() => {
    const requestedCode = readEventCodeFromUrl();
    const savedParticipant = session.state.participant;
    const savedCode = String(savedParticipant?.eventCode ?? '');
    if (savedParticipant && (!requestedCode || savedCode !== requestedCode)) {
      session.clear();
    }
    setSessionChecked(true);
    // Проверка намеренно выполняется только при первом открытии приложения.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Настройки загружаются по коду мероприятия. Глобальный /quest-config/
  // не используется: он мог показывать квест, выбранный администратором по умолчанию.
  useEffect(() => {
    if (!EVENT_CODE_PATTERN.test(eventCode)) {
      setEventLookup({ code: eventCode, loading: false, details: null, error: '' });
      return undefined;
    }

    const controller = new AbortController();
    setEventLookup({ code: eventCode, loading: true, details: null, error: '' });
    getEventDetails(eventCode, { signal: controller.signal })
      .then((details) => {
        setEventLookup({ code: eventCode, loading: false, details, error: '' });
      })
      .catch((error) => {
        if (error.name === 'AbortError') return;
        const message = error.status === 404
          ? 'Мероприятие с таким кодом не найдено. Проверьте код.'
          : error.status === 0
            ? 'Не удалось связаться с сервером. Проверьте подключение.'
            : error.message || 'Не удалось загрузить мероприятие.';
        setEventLookup({ code: eventCode, loading: false, details: null, error: message });
      });
    return () => controller.abort();
  }, [eventCode]);

  const lookupMatchesCode = eventLookup.code === eventCode;
  const eventDetails = lookupMatchesCode ? eventLookup.details : null;
  const eventLoading = EVENT_CODE_PATTERN.test(eventCode) && (!lookupMatchesCode || eventLookup.loading);
  const eventLookupError = lookupMatchesCode ? eventLookup.error : '';
  const activeParticipant = state.status === 'active' ? state.participant : null;
  const questConfig = activeParticipant?.quest ?? eventDetails?.quest ?? null;
  const activeQuestKey = normalizeQuestKey(questConfig?.key || MOCK_QUEST_KEY);
  const questDefinition = QUEST_REGISTRY[activeQuestKey];
  const completedSummary = questConfig && eventCode
    ? readCompletion(questConfig.key, eventCode)
    : null;

  function updateEventCode(value) {
    const clean = value.replace(/\D/g, '').slice(0, 8);
    setStartRequested(false);
    setEventCode(clean);
    const params = new URLSearchParams(window.location.search);
    if (clean) params.set('event', clean);
    else params.delete('event');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname || '/'}${query ? `?${query}` : ''}`);
  }

  // Завершение в другой вкладке учитывается только в рамках того же мероприятия.
  useEffect(() => {
    const syncCompletion = (event) => {
      if (!isCompletionStorageKey(event.key)) return;
      const participant = session.state.participant;
      if (participant && readCompletion(participant.quest?.key, participant.eventCode)) session.clear();
      refreshCompletion((value) => value + 1);
    };
    window.addEventListener('storage', syncCompletion);
    return () => window.removeEventListener('storage', syncCompletion);
  }, [session]);

  useEffect(() => {
    document.title = state.status === 'active'
      ? `${questConfig?.title || questDefinition.title} — квест`
      : eventDetails?.title ? `${eventDetails.title} — регистрация` : 'Начать квест';
  }, [state.status, questConfig?.title, questDefinition.title, eventDetails?.title]);

  // Завершение восстанавливаем только после проверки, относится ли локальная сессия к URL.
  useEffect(() => {
    if (!sessionChecked) return;
    if (state.status === 'finished' && !summary) {
      setSummary(session.getSummary());
      session.clear();
    }
  }, [sessionChecked, state.status, summary, session]);

  async function register(firstName, lastName, code, nicknameGenerated = false) {
    // Этот обработчик вызывается только из отправки формы по кнопке.
    // Не переводим пользователя на экран результата во время ввода кода.
    setStartRequested(true);
    if (!eventDetails?.quest?.key) {
      throw new Error('Сначала введите действующий код мероприятия.');
    }
    if (!eventDetails.is_active) {
      throw new Error('Регистрация на это мероприятие закрыта.');
    }
    await session.register(firstName, lastName, eventDetails.quest.key, code, nicknameGenerated);
    setNotice('');
    await session.loadTasks().catch(() => {});
  }

  const finish = useCallback((reason) => {
    if (finishInFlight.current) return finishInFlight.current;
    setFinishError('');
    setFinishPending(true);
    const operation = (async () => {
      try {
        const result = await session.finish(reason);
        setSummary({ ...result, questKey: normalizeQuestKey(result.questKey || activeQuestKey) });
        session.clear();
        return true;
      } catch (error) {
        setFinishError(
          error.status === 0
            ? 'Не удалось сохранить результат на сервере. Проверьте соединение и повторите завершение смены.'
            : `Не удалось завершить смену: ${error.message}`,
        );
        return false;
      } finally {
        setFinishPending(false);
      }
    })();
    finishInFlight.current = operation;
    operation.finally(() => { if (finishInFlight.current === operation) finishInFlight.current = null; });
    return operation;
  }, [session, activeQuestKey]);

  const handleSessionLost = useCallback(() => {
    session.clear();
    setNotice('Сессия не найдена на сервере. Начните смену заново.');
  }, [session]);

  if (!sessionChecked) {
    return (
      <ScreenShell>
        <div className="stage-status welcome-loading">
          <Loader2 size={22} className="is-spinning" />
          Подготавливаем страницу...
        </div>
      </ScreenShell>
    );
  }

  if (shouldShowCompletionScreen({ summary, completedSummary, startRequested })) {
    return (
      <ScreenShell>
        <FinishScreen summary={summary ?? completedSummary} />
      </ScreenShell>
    );
  }

  if (state.status !== 'active') {
    const registrationError = eventLookupError || (!eventLoading && eventDetails && !eventDetails.is_active
      ? 'Регистрация на это мероприятие закрыта.'
      : '');
    return (
      <ScreenShell>
        <RegistrationScreen
          notice={notice}
          onRegister={register}
          eventCode={eventCode}
          onEventCodeChange={updateEventCode}
          event={eventDetails}
          eventLoading={eventLoading}
          eventError={registrationError}
        />
      </ScreenShell>
    );
  }

  return (
    <QuestScreen
      state={state}
      session={session}
      onFinish={finish}
      onSessionLost={handleSessionLost}
      questDefinition={questDefinition}
      questConfig={questConfig ?? getFallbackQuestConfig(activeQuestKey)}
      finishError={finishError}
      finishPending={finishPending}
    />
  );
}

function ScreenShell({ children }) {
  return (
    <main
      className="screen-shell"
      style={{ '--accent': DEFAULT_ACCENT.accent, '--accent-rgb': DEFAULT_ACCENT.accentRgb }}
    >
      <div className="scanlines" aria-hidden="true" />
      {children}
    </main>
  );
}

function QuestScreen({
  state,
  session,
  onFinish,
  onSessionLost,
  questDefinition,
  questConfig,
  finishError,
  finishPending,
}) {
  const { participant, tasks, active, solved, attempts, points, showBriefing, readStories } = state;
  const [tasksStatus, setTasksStatus] = useState(() => ({ loading: tasks.length === 0, error: null }));
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [showFinishModal, setShowFinishModal] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [showSkipModal, setShowSkipModal] = useState(false);
  const remainingSeconds = useOnlineTimer(session, participant.token, onFinish, onSessionLost);
  const timeExpired = remainingSeconds === 0;
  const BrandIcon = questDefinition.key === 'orlov' ? TerminalSquare : PawPrint;

  // Фронтенд показывает интерфейсы, соответствующие task_type из API.
  const questTasks = useMemo(
    () => tasks.filter((task) => questDefinition.tasks[task.taskType])
      .map((task) => ({ ...task, ...questDefinition.tasks[task.taskType] })),
    [tasks, questDefinition],
  );

  const loadTasks = useCallback(async () => {
    setTasksStatus({ loading: true, error: null });
    try {
      await session.loadTasks();
      setTasksStatus({ loading: false, error: null });
    } catch (error) {
      if (error.status === 401) {
        onSessionLost();
        return;
      }
      if (error.data?.code === 'time_expired') await onFinish('timeout');
      setTasksStatus({ loading: false, error });
    }
  }, [session, onSessionLost, onFinish]);

  useEffect(() => {
    if (tasks.length === 0) loadTasks();
  }, [tasks.length, loadTasks]);

  const index = Math.min(active, Math.max(questTasks.length - 1, 0));
  const task = questTasks[index];

  useEffect(() => {
    setFeedback(null);
  }, [task?.taskType, showBriefing]);

  const markStoryRead = useCallback((storyKey) => session.markStoryRead(storyKey), [session]);
  const solvedTasks = questTasks.filter((item) => solved.includes(item.taskType));
  const score = solvedTasks.reduce((sum, item) => sum + (points[item.taskType] ?? 0), 0);
  const progress = questTasks.length ? Math.round((solvedTasks.length / questTasks.length) * 100) : 0;
  const unlocked = getUnlockedTasks(questTasks, solved, state.skipped);
  const accent = task ?? DEFAULT_ACCENT;

  async function submitAnswer(answer) {
    if (timeExpired || finishPending) return;
    setPending(true);
    setFeedback(null);
    try {
      const result = await session.submitAnswer(task.taskType, answer);
      if (session.state.status !== 'active' || session.state.participant?.token !== participant.token) return;
      if (result.correct) {
        session.setShowBriefing(true);
      } else {
        setFeedback({
          type: 'wrong',
          message: `Не сходится. Попытка ${result.attemptsCount} засчитана — проверьте решение и попробуйте ещё раз.`,
        });
      }
    } catch (error) {
      if (error.status === 401) {
        onSessionLost();
        return;
      }
      if (error.data?.code === 'time_expired') {
        await onFinish('timeout');
        return;
      }
      setFeedback({
        type: 'error',
        message: error.status === 0
          ? 'Не удалось связаться с сервером. Проверьте интернет и нажмите ещё раз — ответ не потеряется.'
          : `Не удалось проверить ответ: ${error.message}`,
      });
    } finally {
      setPending(false);
    }
  }

  async function revealHint() {
    if (timeExpired || finishPending) return;
    setPending(true);
    try { await session.revealHint(task.taskType); }
    catch (error) {
      if (error.data?.code === 'time_expired') await onFinish('timeout');
      throw error;
    }
    finally { setPending(false); }
  }

  function goNext() {
    if (index < questTasks.length - 1) {
      session.setActive(index + 1);
      session.setShowBriefing(true);
    }
  }

  function openTask(taskIndex) {
    session.setActive(taskIndex);
    session.setShowBriefing(true);
    setRailOpen(false);
  }

  return (
    <main className="app-shell" style={{ '--accent': accent.accent, '--accent-rgb': accent.accentRgb }}>
      <div className="scanlines" aria-hidden="true" />
      <aside className={`side-rail ${railOpen ? 'is-open' : ''}`}>
        <div className="rail-top">
          <div className="brand">
            <div className="brand-mark"><BrandIcon size={23} /></div>
            <div>
              <p>{questConfig.title || questDefinition.title}</p>
              <span>Смена: {participant.firstName} {participant.lastName}</span>
            </div>
          </div>

          <button
            className="ghost-action rail-toggle"
            aria-expanded={railOpen}
            aria-controls="rail-details"
            aria-label={railOpen ? 'Скрыть меню' : 'Показать меню'}
            onClick={() => setRailOpen((open) => !open)}
          >
            <strong>{progress}%</strong>
            {railOpen ? <X size={18} /> : <Menu size={18} />}
          </button>

          <div className={`online-timer ${remainingSeconds !== null && remainingSeconds <= 60 ? 'is-warning' : ''}`} role="timer" aria-label="Оставшееся время">
            <span><Clock3 size={15} /> Осталось</span>
            <strong>{remainingSeconds === null ? '—:—' : formatDuration(remainingSeconds)}</strong>
          </div>
          <div className="rail-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
        </div>

        <div className="rail-details" id="rail-details">
          <div className="progress-block">
            <div className="progress-head"><span>Прогресс</span><strong>{progress}%</strong></div>
            <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
          </div>

          <nav className="mission-nav" aria-label="Задания квеста">
            {questTasks.map((item, itemIndex) => {
              const Icon = item.icon;
              const done = solved.includes(item.taskType);
              return (
                <button
                  key={item.taskType}
                  className={`nav-node ${index === itemIndex ? 'active' : ''} ${done ? 'done' : ''}`}
                  disabled={!unlocked[itemIndex] || pending || finishPending || timeExpired}
                  onClick={() => openTask(itemIndex)}
                >
                  <Icon size={18} />
                  <span>{item.label}{state.skipped.includes(item.taskType) && !done ? ' · пропущено' : ''}</span>
                  {done && <Check size={16} />}
                </button>
              );
            })}
          </nav>

          <div className="signal-panel">
            <div className="panel-title"><Globe2 size={16} />Журнал смены</div>
            <code>{questDefinition.personalize(questDefinition.shiftStartLog, participant.firstName)}</code>
            {solvedTasks.map((item) => <code key={item.taskType}>{item.log}</code>)}
          </div>

          <div className="rail-actions">
            <a className="ghost-action leaderboard-link" href={participant.eventCode ? `/leaderboard?event=${encodeURIComponent(participant.eventCode)}` : "/leaderboard"}><Trophy size={16} />Лидерборд</a>
            <button
              className="ghost-action"
              onClick={() => { setRailOpen(false); setShowFinishModal(true); }}
            >
              <LogOut size={16} />Завершить смену
            </button>
          </div>
        </div>
      </aside>

      {showSkipModal && task && (
        <ConfirmModal
          title="Пропустить задание?"
          confirmLabel="Пропустить"
          confirmDisabled={finishPending || timeExpired}
          cancelLabel="Продолжить решение"
          onCancel={() => setShowSkipModal(false)}
          onConfirm={() => {
            session.skipTask(task.taskType);
            setShowSkipModal(false);
          }}
        >
          <p>За пропущенное задание баллы не начисляются. Вернуться к его решению нельзя. Вы получите информацию для продолжения сюжета.</p>
        </ConfirmModal>
      )}

      {showFinishModal && (
        <ConfirmModal
          title="Завершить смену?"
          confirmLabel={finishPending ? 'Сохраняем...' : 'Завершить'}
          cancelLabel="Продолжить смену"
          confirmDisabled={finishPending}
          onCancel={() => setShowFinishModal(false)}
          onConfirm={async () => {
            const finished = await onFinish('gave_up');
            if (finished) setShowFinishModal(false);
          }}
        >
          <p>
            Квест закончится, а ваш результат — {score} {plural(score, ['балл', 'балла', 'баллов'])}, решено{' '}
            {solvedTasks.length} из {questTasks.length} — попадёт в рейтинг. Продолжить с этого места потом не получится.
          </p>
          {finishError && <p className="submit-feedback is-error" role="alert">{finishError}</p>}
        </ConfirmModal>
      )}

      <section className="stage">
        <QuestContentProtection participant={participant}>
        {timeExpired && <p className="submit-feedback" role="status">Время вышло. Сохраняем результат на сервере.</p>}
        {finishError && !showFinishModal && <p className="submit-feedback is-error finish-error" role="alert">{finishError}</p>}
        {!task ? (
          <TasksStatus status={tasksStatus} hasTasks={tasks.length > 0} onRetry={loadTasks} />
        ) : (
          <>
            <header className="stage-header">
              <div>
                <span className="eyebrow">
                  Блок {task.block + 1} / {questDefinition.blocks.length} · {questDefinition.blocks[task.block]} · Задание {index + 1} / {questTasks.length}
                </span>
                <h1>{task.title}</h1>
              </div>
              <div className="module-token"><task.icon size={24} /><span>{task.label}</span></div>
            </header>

            <div className="task-content">
            {state.skipped.includes(task.taskType) && !solved.includes(task.taskType) && (
              <p className="submit-feedback" role="status">Задание пропущено, баллы не начислены. Доступен только сюжетный итог.</p>
            )}
            {!solved.includes(task.taskType) && !state.skipped.includes(task.taskType) && (
              <div className="action-row task-skip-actions">
                <button className="ghost-action" disabled={pending || finishPending || timeExpired} onClick={() => setShowSkipModal(true)}>
                  Пропустить задание
                </button>
              </div>
            )}

            {showBriefing || state.skipped.includes(task.taskType) ? (
              <QuestStory
                task={task}
                participant={participant}
                personalizeText={questDefinition.personalize}
                isSolved={solved.includes(task.taskType)}
                isSkipped={state.skipped.includes(task.taskType)}
                isFinal={index === questTasks.length - 1}
                earned={points[task.taskType]}
                readStories={readStories}
                onRead={markStoryRead}
                onStart={() => session.setShowBriefing(false)}
                onNext={goNext}
                onFinish={() => solvedTasks.length === questTasks.length ? onFinish('completed') : setShowFinishModal(true)}
                finishPending={finishPending}
                storyLabel={questDefinition.key === 'orlov' ? 'Терминал расследования' : 'Терминал лаборатории'}
              />
            ) : (
              <ChallengeFrame
                task={task}
                solved={solved.includes(task.taskType)}
                attempts={attempts[task.taskType] ?? 0}
                onBrief={() => session.setShowBriefing(true)}
                hintReceipt={state.hints[task.taskType]}
                onRevealHint={revealHint}
                pending={pending || finishPending || timeExpired}
              >
                <task.component
                  key={task.taskType}
                  solved={solved.includes(task.taskType)}
                  submit={{ pending: pending || finishPending || timeExpired, feedback, onSubmit: submitAnswer }}
                />
              </ChallengeFrame>
            )}
            </div>
          </>
        )}
        </QuestContentProtection>
      </section>
    </main>
  );
}

function QuestStory({
  task,
  participant,
  personalizeText,
  isSolved,
  isSkipped,
  isFinal,
  earned,
  readStories,
  onRead,
  onStart,
  onNext,
  onFinish,
  finishPending,
  storyLabel,
}) {
  const resolved = isSolved || isSkipped;
  const storyKey = `${task.taskType}-${resolved ? 'outcome' : 'intro'}`;
  return (
    <>
      {isSolved && (
        <p className="reward-banner" role="status">
          <Check size={16} />
          Верно! +{earned ?? task.points} {plural(earned ?? task.points, ['балл', 'балла', 'баллов'])}
        </p>
      )}
      <StoryInterlude
        key={storyKey}
        storyKey={storyKey}
        text={personalizeText(resolved ? task.outcome : task.intro, participant.firstName)}
        isSolved={resolved}
        isFinal={isFinal}
        hasPlayed={readStories.includes(storyKey)}
        onRead={onRead}
        onStart={onStart}
        onNext={onNext}
        onFinish={onFinish}
        finishPending={finishPending}
        transmissionLabel={storyLabel}
      />
    </>
  );
}

function TasksStatus({ status, hasTasks, onRetry }) {
  if (status.loading) {
    return <div className="stage-status"><Loader2 size={22} className="is-spinning" />Загружаем задания...</div>;
  }
  return (
    <div className="stage-status">
      <AlertTriangle size={22} />
      {status.error
        ? status.error.status === 0
          ? 'Не удалось загрузить задания: сервер не отвечает.'
          : `Не удалось загрузить задания: ${status.error.message}`
        : hasTasks
          ? 'Для заданий активного квеста нет подходящего интерфейса. Проверьте версию фронтенда.'
          : 'Сейчас нет активных заданий. Обратитесь к организаторам.'}
      <button className="primary-action" onClick={onRetry}><RotateCcw size={16} />Повторить</button>
    </div>
  );
}
