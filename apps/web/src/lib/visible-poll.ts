/** Run at most one request at a time and stop scheduling work in hidden tabs. */
export function pollWhileVisible(
  poll: (signal: AbortSignal) => Promise<number | null>,
  initialDelay = 0,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let stopped = false;

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!document.hidden && !stopped && !active)
      timer = setTimeout(() => void tick(), delay);
  }

  async function tick() {
    if (document.hidden || stopped || active) return;
    active = true;
    try {
      const retry = await poll(controller.signal);
      active = false;
      if (retry === null) stop();
      else schedule(retry);
    } catch {
      stop();
    }
  }

  function onVisibilityChange() {
    schedule(0);
  }

  function stop() {
    stopped = true;
    controller.abort();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  schedule(initialDelay);
  return stop;
}
