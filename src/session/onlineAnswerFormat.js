// The paper-compatible Django API expects short answers for Manul tasks 4–6.
// The online widgets still collect intermediate selections. Verify those
// selections before sending the final answer; an invalid intermediate step
// must not be accepted just because its final answer happens to be correct.
const INTERMEDIATE_STEPS = Object.freeze({
  probability: 'AA,Aa,Aa,aa',
  paternity: '15,9,22,17',
  mutation: 'range_len|neq|i_plus_1|diff',
});

export function formatOnlineAnswer(questKey, taskType, answer) {
  if (questKey !== 'zoo' || !Object.hasOwn(INTERMEDIATE_STEPS, taskType)) return answer;
  if (typeof answer !== 'string') return '';
  const separator = answer.lastIndexOf('|');
  if (separator === -1 || answer.slice(0, separator) !== INTERMEDIATE_STEPS[taskType]) return '';
  // Empty answers are valid API requests but rejected for these three tasks,
  // so an invalid intermediate solution still counts as a failed attempt.
  return answer.slice(separator + 1);
}
