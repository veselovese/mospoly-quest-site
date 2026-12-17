import test from 'node:test';
import assert from 'node:assert/strict';
import { generateNickname, NICKNAME_COUNT, NoAvailableNicknamesError, registerWithUniqueNickname } from '../src/utils/nickname.js';

test('ник совместим с двумя обязательными полями API и меняется при повторной генерации', () => {
  assert.ok(NICKNAME_COUNT >= 500);
  let previous;
  for (let i = 0; i < 2000; i += 1) {
    const nickname = generateNickname(previous);
    for (const value of Object.values(nickname)) {
      assert.match(value, /^[А-ЯЁ][а-яё]+$/u);
      assert.ok(value.length <= 50);
    }
    assert.notDeepEqual(nickname, previous);
    previous = nickname;
  }
});


test('повторная генерация случайно выбирает только ещё не проверенные варианты', () => {
  const seen = [];
  let candidate = generateNickname();
  while (candidate) {
    seen.push(candidate);
    candidate = generateNickname(null, seen);
  }
  assert.equal(seen.length, NICKNAME_COUNT);
  assert.equal(new Set(seen.map((item) => `${item.firstName}\u0000${item.lastName}`)).size, NICKNAME_COUNT);
  assert.ok(seen.every((item) => !/\d/.test(item.firstName + item.lastName)));
});

test('при nickname_taken регистрация автоматически пробует новый случайный ник', async () => {
  const tried = [];
  const accepted = await registerWithUniqueNickname(generateNickname(), async (candidate) => {
    tried.push(candidate);
    if (tried.length < 3) {
      const error = new Error('nickname is taken');
      error.status = 409;
      error.data = { code: 'nickname_taken' };
      throw error;
    }
    return { accepted: true, candidate };
  });

  assert.equal(tried.length, 3);
  assert.equal(new Set(tried.map((item) => `${item.firstName}\u0000${item.lastName}`)).size, 3);
  assert.equal(accepted.accepted, true);
  assert.deepEqual(accepted.candidate, tried[2]);
});

test('прочие ошибки регистрации не вызывают повторную генерацию', async () => {
  let calls = 0;
  await assert.rejects(
    registerWithUniqueNickname(generateNickname(), async () => {
      calls += 1;
      const error = new Error('event closed');
      error.status = 403;
      throw error;
    }),
    { message: 'event closed' },
  );
  assert.equal(calls, 1);
});

test('при исчерпании всех 576 ников числовые суффиксы не добавляются', async () => {
  const tried = new Set();
  await assert.rejects(
    registerWithUniqueNickname(generateNickname(), async (candidate) => {
      tried.add(`${candidate.firstName}\u0000${candidate.lastName}`);
      const error = new Error('nickname is taken');
      error.status = 409;
      error.data = { code: 'nickname_taken' };
      throw error;
    }),
    NoAvailableNicknamesError,
  );
  assert.equal(tried.size, NICKNAME_COUNT);
});
