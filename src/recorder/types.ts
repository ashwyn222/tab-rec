// Shared message and state types between popup, background service worker,
// and the offscreen document.

export type RecorderStatus =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "processing"
  | "error";

export interface RecorderState {
  status: RecorderStatus;
  /** Wall-clock ms when the current recording started. */
  startedAt: number | null;
  /** Total ms the recording has been paused for. */
  pausedAccumMs: number;
  /** Wall-clock ms when the current pause began. */
  pauseStartedAt: number | null;
  /** Whether tab audio is being captured. */
  includeAudio: boolean;
  /** Whether the microphone is mixed into the recording. */
  includeMic: boolean;
  /** Whether to run a 3-second countdown before recording starts. */
  countdownEnabled: boolean;
  /**
   * Remaining countdown in milliseconds while status="starting".
   * Null when no countdown is active.
   */
  countdownMs: number | null;
  /** Title of the tab currently being captured (used for filenames). */
  tabTitle: string | null;
  /** Tab id being captured. */
  tabId: number | null;
  /** Last error message, if any. */
  error: string | null;
}

export const COUNTDOWN_DURATION_MS = 3000;

export const initialState: RecorderState = {
  status: "idle",
  startedAt: null,
  pausedAccumMs: 0,
  pauseStartedAt: null,
  includeAudio: true,
  includeMic: false,
  countdownEnabled: false,
  countdownMs: null,
  tabTitle: null,
  tabId: null,
  error: null,
};

// --------------------------------------------------------------------------
// Popup → background messages
// --------------------------------------------------------------------------

export type PopupMessage =
  | { type: "GET_STATE" }
  | { type: "START_RECORDING"; includeAudio: boolean; includeMic: boolean }
  | { type: "STOP_RECORDING" }
  | { type: "PAUSE_RECORDING" }
  | { type: "RESUME_RECORDING" }
  | {
      type: "SET_PREFERENCES";
      includeAudio?: boolean;
      includeMic?: boolean;
      countdownEnabled?: boolean;
    }
  | { type: "CLEAR_ERROR" };

export type PopupResponse =
  | { ok: true; state: RecorderState }
  | { ok: false; error: string };

// --------------------------------------------------------------------------
// Background ↔ offscreen messages
// --------------------------------------------------------------------------

export type BackgroundToOffscreen =
  | {
      type: "OFFSCREEN_START";
      streamId: string;
      includeAudio: boolean;
      includeMic: boolean;
    }
  | { type: "OFFSCREEN_STOP" }
  | { type: "OFFSCREEN_PAUSE" }
  | { type: "OFFSCREEN_RESUME" };

export type OffscreenToBackground =
  | { type: "OFFSCREEN_READY" }
  | { type: "OFFSCREEN_STARTED" }
  | { type: "OFFSCREEN_PAUSED" }
  | { type: "OFFSCREEN_RESUMED" }
  | {
      type: "OFFSCREEN_FINISHED";
      /** A blob: URL to the finished recording, created in the offscreen doc. */
      blobUrl: string;
      mimeType: string;
      sizeBytes: number;
      durationMs: number;
    }
  | { type: "OFFSCREEN_ERROR"; error: string }
  /** Non-fatal problem: recording continues (e.g. mic unavailable). */
  | { type: "OFFSCREEN_WARNING"; warning: string };

// --------------------------------------------------------------------------
// Background → popup broadcast (state updates)
// --------------------------------------------------------------------------

export interface StateBroadcast {
  type: "STATE_UPDATE";
  state: RecorderState;
}

// Discriminator helper.
export function isStateBroadcast(msg: unknown): msg is StateBroadcast {
  return (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { type?: string }).type === "STATE_UPDATE"
  );
}
