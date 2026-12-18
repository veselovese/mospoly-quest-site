import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOnlineAnswer } from '../src/session/onlineAnswerFormat.js';

const cases = [
  ['probability', 'AA,Aa,Aa,aa|25', '25'],
  ['paternity', '15,9,22,17|timofey', 'timofey'],
  ['mutation', 'range_len|neq|i_plus_1|diff|7,18,24', '7,18,24'],
];

test('all three online widget formats are converted for the original Django API', () => {
  for (const [type, composite, expected] of cases) assert.equal(formatOnlineAnswer('zoo', type, composite), expected);
});

test('correct final answer with wrong or missing intermediate solution is sent as a failed attempt', () => {
  for (const [type, , expected] of cases) {
    assert.equal(formatOnlineAnswer('zoo', type, `wrong|${expected}`), '');
    assert.equal(formatOnlineAnswer('zoo', type, expected), '');
  }
  assert.equal(formatOnlineAnswer('zoo', 'mutation', 'ref|eq|i|diff|7,18,24'), '');
});

test('wrong final answer with correct intermediate solution is still validated by the server', () => {
  assert.equal(formatOnlineAnswer('zoo', 'probability', 'AA,Aa,Aa,aa|50'), '50');
  assert.equal(formatOnlineAnswer('zoo', 'paternity', '15,9,22,17|pushok'), 'pushok');
  assert.equal(formatOnlineAnswer('zoo', 'mutation', 'range_len|neq|i_plus_1|diff|8,18,24'), '8,18,24');
});

test('all other task types and quests retain their existing answer format', () => {
  assert.equal(formatOnlineAnswer('zoo', 'binary', '101101'), '101101');
  assert.equal(formatOnlineAnswer('zoo', 'assembly', 'C,F,A,E,B'), 'C,F,A,E,B');
  assert.equal(formatOnlineAnswer('orlov', 'orlov_sql', "room, terminal|user_id = 'orlov'|ts DESC|1"), "room, terminal|user_id = 'orlov'|ts DESC|1");
});
