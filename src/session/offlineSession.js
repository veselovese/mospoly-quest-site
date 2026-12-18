// Отдельное хранилище офлайн-прохождения. Онлайн-сессия использует свой ключ.
export const OFFLINE_SESSION_KEY = 'polytech-offline-session:v1';

export function loadOfflineSession() {
  try {
    const raw = localStorage.getItem(OFFLINE_SESSION_KEY);
    if (!raw) return null;

    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    if (!['identity', 'timer', 'answers', 'expired', 'submitted'].includes(value.stage)) return null;

    // Для незавершённой сессии токен обязателен. Завершённый экран можно восстановить
    // по локальному результату без сохранения секретного токена.
    const isTerminal = value.stage === 'submitted' || value.stage === 'expired';
    if (!isTerminal && (!value.token || typeof value.token !== 'string')) return null;
    if (typeof value.participantId !== 'string' || typeof value.participantCode !== 'string') return null;
    if (typeof value.firstName !== 'string' || typeof value.lastName !== 'string') return null;

    return {
      ...value,
      middleName: typeof value.middleName === 'string' ? value.middleName : '',
      answers: value.answers && typeof value.answers === 'object' ? value.answers : {},
    };
  } catch {
    return null;
  }
}

export function saveOfflineSession(session) {
  try {
    if (session) localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(OFFLINE_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

export function clearOfflineSession() {
  return saveOfflineSession(null);
}
