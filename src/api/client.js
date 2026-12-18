// Клиент API бэкенда квеста. Контракт описан в документе «Backend (1)» (ссылка в CLAUDE.md)

// Базовый адрес API: по умолчанию тот же домен (/api), для разработки можно задать VITE_API_URL
const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

// Режим без бэкенда: запросы обрабатывает мок в localStorage (npm run dev:mock)
const USE_MOCK = import.meta.env.VITE_API_MOCK === 'true';

export class ApiError extends Error {
  constructor(message, { status = 0, data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    // 0 — сервер недоступен, иначе HTTP-статус ответа
    this.status = status;
    this.data = data;
  }
}

// Выполняет запрос к API и возвращает разобранный JSON
export async function request(path, { method = 'GET', token, body, signal } = {}) {
  if (USE_MOCK) {
    const { mockRequest } = await import('./mock.js');
    return mockRequest(path, { method, token, body, signal });
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Token ${token}`;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Нет связи с сервером');
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(data?.detail || `Ошибка сервера (${response.status})`, {
      status: response.status,
      data,
    });
  }

  if (data === null) {
    throw new ApiError('Сервер вернул ответ не в формате JSON', { status: response.status });
  }

  return data;
}

// Конфигурация, которую выбрал организатор в административной панели бэкенда.
export function getQuestConfig({ signal } = {}) {
  return request('/quest-config/', { signal });
}

// Регистрация участника по коду мероприятия: сервер сам назначает ему квест этого мероприятия.
export function registerParticipant({ firstName, lastName, eventCode, nicknameGenerated = false }) {
  const body = {
    first_name: firstName,
    last_name: lastName,
    nickname_generated: Boolean(nicknameGenerated),
  };
  if (eventCode) body.event_code = eventCode;
  return request('/participants/', { method: 'POST', body });
}

// Активные задания участника (без правильных ответов)
export function getTasks(token) {
  return request('/tasks/', { token });
}

// Отправка ответа: бэкенд проверяет его, сохраняет попытку и начисляет баллы
export function submitAttempt(token, taskId, answer) {
  return request(`/tasks/${taskId}/attempts/`, {
    method: 'POST',
    token,
    body: { answer },
  });
}

// Фиксация полного или досрочного завершения на сервере.
export function finishParticipant(token, reason) {
  return request('/participants/finish/', {
    method: 'POST',
    token,
    body: { reason },
  });
}

// Старый общий рейтинг оставлен для совместимости со старыми ссылками.
export function getRanking({ signal } = {}) {
  return request('/ranking/', { signal });
}

// Публичные сведения о конкретном мероприятии.
export function getEventDetails(eventCode, { signal } = {}) {
  return request(`/events/${encodeURIComponent(String(eventCode))}/`, { signal });
}

// Рейтинг строго в рамках мероприятия, а не активного квеста в целом.
export function getEventRanking(eventCode, { signal } = {}) {
  return request(`/events/${encodeURIComponent(String(eventCode))}/ranking/`, { signal });
}

// Идемпотентное открытие подсказки: сервер фиксирует номер до выдачи текста.
export function revealTaskHint(token, taskId, hintIndex) {
  return request(`/tasks/${taskId}/hints/`, {
    method: 'POST', token, body: { hint_index: hintIndex },
  });
}

// Отдельный сценарий регистрации участника с бумажным бланком.
export function registerOfflineParticipant({ firstName, lastName, middleName = '', eventCode }) {
  return request('/offline/participants/', {
    method: 'POST',
    body: {
      event_code: String(eventCode).trim(),
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      middle_name: middleName.trim(),
    },
  });
}

// Таймер запускается только после того, как участник подтвердил запись кода на бланк.
export function startOfflineParticipant(token) {
  return request('/offline/participants/start/', { method: 'POST', token });
}

// Серверное состояние сессии — источник истины при восстановлении страницы и таймера.
export function getOfflineParticipant(token, { signal } = {}) {
  return request('/offline/participants/me/', { token, signal });
}

// Все ответы офлайн-участника отправляются одним запросом.
export function submitOfflineAnswers(token, answers) {
  return request('/offline/answers/', {
    method: 'POST',
    token,
    body: { answers },
  });
}
