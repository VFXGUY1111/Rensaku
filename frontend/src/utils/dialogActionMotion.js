export const SUCCESS_HOLD_MS = 560;
export const EXIT_ANIMATION_MS = 160;

export function prefersReducedMotion() {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return Boolean(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export function effectiveSuccessHoldMs(reducedMotion = prefersReducedMotion()) {
  return reducedMotion ? 0 : SUCCESS_HOLD_MS;
}

export function createActionCloseScheduler(
  setTimer = (fn, ms) => window.setTimeout(fn, ms),
  clearTimer = (id) => window.clearTimeout(id),
) {
  const timers = new Map();

  const cancel = (key) => {
    if (!timers.has(key)) return;
    clearTimer(timers.get(key));
    timers.delete(key);
  };

  const cancelAll = () => {
    for (const id of timers.values()) {
      clearTimer(id);
    }
    timers.clear();
  };

  const schedule = (key, delayMs, callback) => {
    cancel(key);
    const delay = Math.max(0, Number(delayMs) || 0);
    if (delay === 0) {
      callback();
      return;
    }
    const id = setTimer(() => {
      timers.delete(key);
      callback();
    }, delay);
    timers.set(key, id);
  };

  return { schedule, cancel, cancelAll };
}
