import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_SESSION_KEY,
  clearOfflineSession,
  loadOfflineSession,
  saveOfflineSession,
} from '../src/session/offlineSession.js';

function installStorage() {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  return values;
}

test('офлайн-сессия сохраняется отдельно и восстанавливает черновик ответов', () => {
  const values = installStorage();
  const session = {
    token: 'secret-token',
    participantId: 'participant-id',
    participantCode: '004821',
    firstName: 'Иван',
    lastName: 'Иванов',
    middleName: '',
    eventCode: '06479',
    stage: 'answers',
    answers: { 12: 'ACGT', 13: '' },
  };

  assert.equal(saveOfflineSession(session), true);
  assert.equal(values.has('zoo-quest-session'), false);
  assert.deepEqual(loadOfflineSession(), session);
  assert.equal(values.has(OFFLINE_SESSION_KEY), true);
});

test('завершённый экран можно восстановить без токена', () => {
  installStorage();
  const session = {
    token: null,
    participantId: 'participant-id',
    participantCode: '000123',
    firstName: 'Анна',
    lastName: 'Петрова',
    stage: 'submitted',
    result: { summary: { score: 10 } },
  };

  saveOfflineSession(session);
  assert.equal(loadOfflineSession().result.summary.score, 10);
});

test('повреждённая или неполная сессия не восстанавливается', () => {
  const values = installStorage();
  values.set(OFFLINE_SESSION_KEY, '{bad-json');
  assert.equal(loadOfflineSession(), null);
  values.set(OFFLINE_SESSION_KEY, JSON.stringify({ stage: 'timer', participantCode: '123456' }));
  assert.equal(loadOfflineSession(), null);
});


test('экран истечения времени восстанавливается после перезагрузки без токена', () => {
  installStorage();
  saveOfflineSession({
    token: null,
    participantId: 'participant-id',
    participantCode: '000124',
    firstName: 'Пётр',
    lastName: 'Сидоров',
    stage: 'expired',
  });
  assert.equal(loadOfflineSession().stage, 'expired');
});

test('очистка удаляет только офлайн-сессию', () => {
  const values = installStorage();
  values.set('zoo-quest-session', 'online');
  values.set(OFFLINE_SESSION_KEY, 'offline');
  clearOfflineSession();
  assert.equal(values.has(OFFLINE_SESSION_KEY), false);
  assert.equal(values.get('zoo-quest-session'), 'online');
});
