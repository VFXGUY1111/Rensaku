export type ActionButtonState = "idle" | "loading" | "success";
export type DialogActionKey = "apply" | "undo" | "rename";

export const SUCCESS_HOLD_MS: number;
export const EXIT_ANIMATION_MS: number;

export function prefersReducedMotion(): boolean;
export function effectiveSuccessHoldMs(reducedMotion?: boolean): number;

export type ActionCloseScheduler = {
  schedule: (key: string, delayMs: number, callback: () => void) => void;
  cancel: (key: string) => void;
  cancelAll: () => void;
};

export function createActionCloseScheduler(
  setTimer?: (fn: () => void, ms: number) => unknown,
  clearTimer?: (id: unknown) => void,
): ActionCloseScheduler;
