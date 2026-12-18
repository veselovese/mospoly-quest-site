import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { onlineClockDeadline, onlineRemainingSeconds } from '../src/session/onlineClock.js';

const sample = {server_time: '2026-01-01T10:00:00Z', deadline_at: '2026-01-01T10:01:00Z'};

test('online timer uses server timestamps and monotonic elapsed time', () => {
  const deadline = onlineClockDeadline(sample, 500);
  assert.equal(deadline, 60500);
  assert.equal(onlineRemainingSeconds(deadline, 500), 60);
  assert.equal(onlineRemainingSeconds(deadline, 60499), 1);
  assert.equal(onlineRemainingSeconds(deadline, 60500), 0);
  assert.equal(onlineRemainingSeconds(deadline, 100000), 0);
  assert.equal(onlineRemainingSeconds(onlineClockDeadline({state: 'timeout'}, 10), 10), 0);
  assert.equal(onlineRemainingSeconds(onlineClockDeadline({state: 'finished'}, 10), 10), null);
  assert.equal(onlineClockDeadline({deadline_at: 'invalid'}, 10), null);
});

test('online session restores server timeout, retries failed finish and remembers result without token', async () => {
  const values = new Map();
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const calls = [];
  let finishRequests = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({url, options});
    if (url.endsWith('/participants/me/')) {
      assert.equal(options.headers.Authorization, 'Token example-token');
      return Response.json({...sample, state: 'timeout', remaining_seconds: 0, finish_reason: 'timeout'});
    }
    if (url.endsWith('/participants/finish/')) {
      assert.deepEqual(JSON.parse(options.body), {reason: 'timeout'});
      if (++finishRequests === 1) throw new Error('network unavailable');
      return Response.json({quest_key: 'zoo', score: 10, solved_tasks: 1, attempts_count: 1,
        time_seconds: 60, finish_reason: 'timeout', finished_at: sample.deadline_at});
    }
    if (url.endsWith('/participants/')) {
      return Response.json({...sample, started_at: sample.server_time, participant_id: 'p1',
        token: 'example-token', first_name: 'Test', last_name: 'Player', event_code: '76543210',
        quest: {key: 'zoo', task_count: 7, time_limit_seconds: 60}});
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const server = await createServer({mode:'production', server:{middlewareMode:true, hmr:false, ws:false}, appType:'custom'});
  try {
    const {QuestSession} = await server.ssrLoadModule('/src/session/QuestSession.js');
    const {readCompletion} = await server.ssrLoadModule('/src/session/completionStore.js');
    const session = new QuestSession();
    await session.register('Test', 'Player', 'zoo', '76543210');
    assert.equal(session.state.participant.deadlineAt, sample.deadline_at);
    assert.ok(session.getRemainingSeconds() > 0);
    const restored = QuestSession.load();
    assert.equal(restored.state.status, 'active');
    assert.equal(restored.getRemainingSeconds(), null);
    await restored.syncOnlineStatus();
    assert.equal(restored.getRemainingSeconds(), 0);
    await assert.rejects(() => restored.finish('timeout'), error => error.status === 0);
    assert.equal(restored.state.status, 'active');
    assert.equal(readCompletion('zoo', '76543210'), null);
    const summary = await restored.finish('timeout');
    assert.equal(summary.finishReason, 'timeout');
    assert.equal(summary.totalTasks, 7);
    assert.equal(summary.score, 10);
    assert.equal(QuestSession.load().state.finishReason, 'timeout');
    restored.clear();
    const completion = readCompletion('zoo', '76543210');
    assert.equal(completion.finishReason, 'timeout');
    assert.equal(completion.token, undefined);
    await assert.rejects(() => restored.register('Test', 'Player', 'zoo', '76543210'), error => error.status === 409);
    assert.equal(finishRequests, 2);
    assert.equal(calls.filter(call => call.url.endsWith('/participants/')).length, 1);
  } finally {
    await server.close();
    globalThis.fetch = originalFetch;
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  }
});
