import test from 'node:test';
import assert from 'node:assert/strict';
import { readCompletion, rememberCompletion } from '../src/session/completionStore.js';

function installStorage() {
  const data = new Map();
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  return data;
}

const baseSummary = {
  firstName: 'Никита',
  lastName: 'Елисеев',
  questKey: 'zoo',
  eventCode: '1001',
  score: 10,
  solvedCount: 1,
  totalTasks: 7,
  attemptsCount: 1,
  durationSeconds: 60,
  finishReason: 'gave_up',
  token: 'do-not-store',
};

test('результат хранится без токена и привязан к мероприятию и типу квеста', () => {
  const data = installStorage();
  rememberCompletion(baseSummary);
  const stored = JSON.parse(data.get('quest-completion:v2:1001:zoo'));
  assert.equal(stored.token, undefined);
  assert.equal(readCompletion('zoo', '1001').score, 10);
  assert.equal(readCompletion('orlov', '1001'), null);
  assert.equal(readCompletion('zoo', '1002'), null);
  assert.equal(readCompletion('zoo', ''), null);
});

test('старое прохождение не блокирует новое мероприятие', () => {
  const data = installStorage();
  data.set('quest-completion:v1:zoo', JSON.stringify({ ...baseSummary, eventCode: undefined }));
  assert.equal(readCompletion('zoo', '2001'), null);
  rememberCompletion({ ...baseSummary, eventCode: '2002', score: 12 });
  assert.equal(readCompletion('zoo', '2002').score, 12);
  assert.equal(readCompletion('zoo', '2001'), null);
});

test('повреждённая или некорректная запись игнорируется', () => {
  const data = installStorage();
  data.set('quest-completion:v2:3001:orlov', '{invalid');
  assert.equal(readCompletion('orlov', '3001'), null);
  rememberCompletion({ ...baseSummary, eventCode: '3001', score: -1 });
  assert.equal(readCompletion('zoo', '3001'), null);
});

test('итог остаётся в памяти, если localStorage недоступен', () => {
  globalThis.localStorage = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } };
  rememberCompletion({ ...baseSummary, eventCode: '4001' });
  assert.equal(readCompletion('zoo', '4001').score, 10);
});
