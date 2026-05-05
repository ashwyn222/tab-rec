import type { RecorderState } from "../recorder/types";

/**
 * Compute the elapsed recording time in milliseconds, accounting for time
 * spent paused. Works regardless of whether the recorder is active, paused,
 * or idle.
 */
export function elapsedMs(state: RecorderState, now: number = Date.now()): number {
  if (state.startedAt === null) return 0;
  const total = now - state.startedAt;
  const pausedNow =
    state.pauseStartedAt !== null ? now - state.pauseStartedAt : 0;
  return Math.max(0, total - state.pausedAccumMs - pausedNow);
}

/** Format milliseconds as `HH:MM:SS` (or `MM:SS` when under an hour). */
export function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}
