// Use the server's own timestamps and monotonic browser time. Do not compare
// the server's deadline directly with the user's wall clock.
export function onlineClockDeadline(payload, now = performance.now()) {
  if (payload?.state === 'timeout') return now;
  if (!payload || (payload.state && payload.state !== 'running')) return null;
  const serverNow = Date.parse(payload.server_time);
  const deadline = Date.parse(payload.deadline_at);
  if (!Number.isFinite(serverNow) || !Number.isFinite(deadline)) return null;
  return now + Math.max(0, deadline - serverNow);
}

export function onlineRemainingSeconds(deadline, now = performance.now()) {
  return Number.isFinite(deadline) ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}
