export function createAttendanceAutosaver({ save, onState = () => {}, delayMs = 700 }) {
  const latest = new Map();
  const queued = new Map();
  const timers = new Map();
  const running = new Set();
  const runningPromises = new Map();

  function clearTimer(key) {
    const timer = timers.get(key);
    if (timer) clearTimeout(timer);
    timers.delete(key);
  }

  function persist(key) {
    if (running.has(key)) return runningPromises.get(key);
    const promise = persistNow(key);
    runningPromises.set(key, promise);
    return promise;
  }

  async function persistNow(key) {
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
      runningPromises.delete(key);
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

  // Cancela o salvamento pendente da chave (ex.: trocar o dia para folga) e
  // espera um salvamento já em andamento terminar, para a folga ser gravada
  // depois dele e não ser desfeita por um ponto que chegou atrasado.
  async function cancel(key) {
    clearTimer(key);
    queued.delete(key);
    while (runningPromises.has(key)) {
      await runningPromises.get(key).catch(() => {});
      clearTimer(key);
      queued.delete(key);
    }
  }

  return { schedule, flush, flushAll, retry, cancel };
}
