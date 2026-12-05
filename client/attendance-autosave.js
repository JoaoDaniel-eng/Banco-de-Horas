export function createAttendanceAutosaver({ save, onState = () => {}, delayMs = 700 }) {
  const latest = new Map();
  const queued = new Map();
  const timers = new Map();
  const running = new Set();

  function clearTimer(key) {
    const timer = timers.get(key);
    if (timer) clearTimeout(timer);
    timers.delete(key);
  }

  async function persist(key) {
    if (running.has(key)) return;
    const operation = queued.get(key);
    if (!operation) return;
    queued.delete(key);
    clearTimer(key);
    running.add(key);
    onState(key, 'saving', operation.version, operation.payload);
    try {
      await save(key, operation.payload, operation.version);
      if (latest.get(key)?.version === operation.version) {
        onState(key, 'saved', operation.version, operation.payload);
      }
    } catch (error) {
      if (latest.get(key)?.version === operation.version) {
        onState(key, 'error', operation.version, operation.payload, error);
      }
    } finally {
      running.delete(key);
      if (queued.has(key)) queueMicrotask(() => void persist(key));
    }
  }

  function schedule(key, payload) {
    const version = (latest.get(key)?.version || 0) + 1;
    const operation = { version, payload };
    latest.set(key, operation);
    queued.set(key, operation);
    onState(key, 'waiting', version, payload);
    clearTimer(key);
    timers.set(key, setTimeout(() => void persist(key), delayMs));
    return version;
  }

  function flush(key) {
    clearTimer(key);
    void persist(key);
  }

  function flushAll() {
    for (const key of queued.keys()) flush(key);
  }

  function retry(key) {
    const operation = latest.get(key);
    if (!operation || queued.has(key)) return;
    queued.set(key, operation);
    flush(key);
  }

  return { schedule, flush, flushAll, retry };
}
