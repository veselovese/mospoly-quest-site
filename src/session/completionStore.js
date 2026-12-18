// Локальная отметка завершения изолирована по мероприятию и типу квеста.
// Старые записи v1 (только по типу квеста) намеренно не блокируют новые мероприятия.
const PREFIX = 'quest-completion:v2:';
const LEGACY_PREFIX = 'quest-completion:v1:';
const memory = new Map();

function makeKey(questKey, eventCode) {
  const code = String(eventCode ?? '');
  if (!/^\d{4,8}$/.test(code) || typeof questKey !== 'string' || !questKey) return null;
  return `${PREFIX}${code}:${questKey}`;
}

export function isCompletionStorageKey(key) {
  return key === null || key?.startsWith(PREFIX) || key?.startsWith(LEGACY_PREFIX);
}

function validSummary(value, questKey, eventCode) {
  return typeof questKey === 'string' && questKey.length > 0
    && String(eventCode ?? '').length > 0
    && value?.questKey === questKey
    && String(value?.eventCode ?? '') === String(eventCode)
    && typeof value.firstName === 'string'
    && typeof value.lastName === 'string'
    && ['completed', 'gave_up', 'timeout'].includes(value.finishReason)
    && ['score', 'solvedCount', 'totalTasks', 'attemptsCount', 'durationSeconds']
      .every((key) => Number.isFinite(value[key]) && value[key] >= 0);
}

export function readCompletion(questKey, eventCode) {
  const key = makeKey(questKey, eventCode);
  if (!key) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (validSummary(saved, questKey, eventCode)) {
      memory.set(key, saved);
      return saved;
    }
  } catch {
    // При недоступном хранилище барьер действует до закрытия вкладки.
  }
  return memory.get(key) ?? null;
}

export function rememberCompletion(summary) {
  if (!validSummary(summary, summary?.questKey, summary?.eventCode)) return;
  // Сохраняем только итог и код мероприятия, без токена и данных сессии.
  const saved = Object.fromEntries([
    'firstName', 'lastName', 'questKey', 'eventCode', 'score', 'solvedCount', 'totalTasks',
    'attemptsCount', 'durationSeconds', 'finishReason', 'finishedAt',
  ].map((key) => [key, summary[key]]));
  const storageKey = makeKey(saved.questKey, saved.eventCode);
  if (!storageKey) return;
  memory.set(storageKey, saved);
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved));
  } catch {
    // Итог остаётся в памяти и не мешает показать успешное завершение.
  }
}
