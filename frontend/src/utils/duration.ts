export function formatElapsedDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  if (safeSeconds === 0) return "<1s";
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}
