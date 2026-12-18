import { useEffect, useState } from 'react';

// Keep the clock synchronized if a tab is suspended, a page is reloaded or
// the server's status changes. Failed finish requests are retried, with the
// persisted session intact, until the server confirms the final result.
export function useOnlineTimer(session, token, onFinish, onSessionLost) {
  const [seconds, setSeconds] = useState(() => session.getRemainingSeconds());

  useEffect(() => {
    let disposed = false;
    let syncing = false;
    let finishing = false;
    let retryAfter = 0;
    const controller = new AbortController();

    function tick() {
      if (disposed || session.state.status !== 'active') return;
      const remaining = session.getRemainingSeconds();
      setSeconds(remaining);
      if (remaining !== 0 || finishing || performance.now() < retryAfter) return;
      finishing = true;
      Promise.resolve(onFinish('timeout')).catch(() => {}).finally(() => {
        finishing = false;
        retryAfter = performance.now() + 3000;
      });
    }

    async function sync() {
      if (disposed || syncing || session.state.status !== 'active') return;
      syncing = true;
      try {
        await session.syncOnlineStatus({ signal: controller.signal });
        tick();
      } catch (error) {
        if (!disposed && error.status === 401) onSessionLost();
      } finally {
        syncing = false;
      }
    }

    tick();
    sync();
    const timerId = window.setInterval(tick, 250);
    const syncId = window.setInterval(sync, 12000);
    const onVisibility = () => { if (!document.hidden) sync(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', sync);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timerId);
      window.clearInterval(syncId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', sync);
    };
  }, [session, token, onFinish, onSessionLost]);

  return seconds;
}
