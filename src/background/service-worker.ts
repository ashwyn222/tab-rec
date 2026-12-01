// TabRec background service worker.
//
// Owns the recorder state machine. The actual MediaRecorder lives inside
// an offscreen document so that recording survives the popup closing.
//
// Flow:
//   popup        -> SW (this file) : START_RECORDING / STOP / PAUSE / RESUME
//   SW           -> offscreen      : OFFSCREEN_START with streamId
//   offscreen    -> SW             : OFFSCREEN_FINISHED with blob: URL
//   SW           -> chrome.downloads
//   SW           -> popup (broadcast STATE_UPDATE)

import {
  COUNTDOWN_DURATION_MS,
  initialState,
  type BackgroundToOffscreen,
  type OffscreenToBackground,
  type PopupMessage,
  type PopupResponse,
  type RecorderState,
  type StateBroadcast,
} from "../recorder/types";
import { buildFilename } from "../utils/filename";

const OFFSCREEN_PATH = "offscreen.html";
const PREFS_KEY = "tabrec.prefs";
const COUNTDOWN_TICK_MS = 100;

interface Preferences {
  includeAudio: boolean;
  includeMic: boolean;
  countdownEnabled: boolean;
}

let state: RecorderState = { ...initialState };
let countdownTimer: ReturnType<typeof setInterval> | null = null;

// ---------------------------------------------------------------------------
// Preferences persistence
// ---------------------------------------------------------------------------

async function loadPreferences(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(PREFS_KEY);
    const prefs = stored[PREFS_KEY] as Partial<Preferences> | undefined;
    if (prefs) {
      const next: Partial<RecorderState> = {};
      if (typeof prefs.includeAudio === "boolean") {
        next.includeAudio = prefs.includeAudio;
      }
      if (typeof prefs.includeMic === "boolean") {
        next.includeMic = prefs.includeMic;
      }
      if (typeof prefs.countdownEnabled === "boolean") {
        next.countdownEnabled = prefs.countdownEnabled;
      }
      if (Object.keys(next).length > 0) {
        state = { ...state, ...next };
        void broadcastState();
      }
    }
  } catch (err) {
    console.warn("[TabRec] failed to load preferences", err);
  }
}

async function savePreferences(): Promise<void> {
  const prefs: Preferences = {
    includeAudio: state.includeAudio,
    includeMic: state.includeMic,
    countdownEnabled: state.countdownEnabled,
  };
  try {
    await chrome.storage.local.set({ [PREFS_KEY]: prefs });
  } catch (err) {
    console.warn("[TabRec] failed to save preferences", err);
  }
}

void loadPreferences();

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

function setState(partial: Partial<RecorderState>): void {
  state = { ...state, ...partial };
  void broadcastState();
}

async function broadcastState(): Promise<void> {
  const message: StateBroadcast = { type: "STATE_UPDATE", state };
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // No listeners (popup closed). Fine — popup will pull on next open.
  }
}

function setError(error: string): void {
  console.error("[TabRec]", error);
  setState({ status: "error", error });
}

function resetState(): void {
  cancelCountdown();
  state = {
    ...initialState,
    includeAudio: state.includeAudio,
    includeMic: state.includeMic,
    countdownEnabled: state.countdownEnabled,
  };
  void broadcastState();
}

function cancelCountdown(): void {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

/**
 * Tick down state.countdownMs at COUNTDOWN_TICK_MS intervals until it reaches
 * zero. Resolves with `true` when the countdown completes, `false` if it was
 * cancelled (status moved away from "starting").
 */
function runCountdown(): Promise<boolean> {
  return new Promise((resolve) => {
    cancelCountdown();
    countdownTimer = setInterval(() => {
      if (state.status !== "starting" || state.countdownMs === null) {
        cancelCountdown();
        resolve(false);
        return;
      }
      const next = state.countdownMs - COUNTDOWN_TICK_MS;
      if (next <= 0) {
        cancelCountdown();
        setState({ countdownMs: null });
        resolve(true);
      } else {
        setState({ countdownMs: next });
      }
    }, COUNTDOWN_TICK_MS);
  });
}

// ---------------------------------------------------------------------------
// Offscreen document lifecycle
// ---------------------------------------------------------------------------

async function ensureOffscreen(): Promise<void> {
  // hasDocument is available from Chrome 116+.
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification:
      "Hosts the MediaRecorder used to record the active tab to a local .webm file.",
  });
}

async function closeOffscreen(): Promise<void> {
  const has = await chrome.offscreen.hasDocument();
  if (has) {
    try {
      await chrome.offscreen.closeDocument();
    } catch (err) {
      console.warn("[TabRec] failed to close offscreen", err);
    }
  }
}

async function sendToOffscreen(msg: BackgroundToOffscreen): Promise<void> {
  await chrome.runtime.sendMessage(msg);
}

// ---------------------------------------------------------------------------
// Recording control
// ---------------------------------------------------------------------------

async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function startRecording(
  includeAudio: boolean,
  includeMic: boolean,
): Promise<void> {
  if (state.status !== "idle" && state.status !== "error") {
    // Already running — ignore double clicks.
    return;
  }

  setState({
    status: "starting",
    error: null,
    includeAudio,
    includeMic,
    pausedAccumMs: 0,
    pauseStartedAt: null,
    startedAt: null,
    countdownMs: null,
  });
  void savePreferences();

  const tab = await getActiveTab();
  if (!tab || tab.id === undefined) {
    setError("No active tab found.");
    return;
  }

  // tabCapture cannot record chrome:// or the Chrome Web Store.
  if (tab.url && /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
    setError(
      "Chrome restricts capturing internal pages (chrome://, the Web Store, etc.). Switch to a normal http(s) tab and try again.",
    );
    return;
  }

  setState({
    tabId: tab.id,
    tabTitle: tab.title ?? null,
  });

  // Optional pre-recording countdown. The activeTab grant is tied to the
  // captured tab and lasts until the user navigates / closes it, so it's
  // safe to defer the actual stream acquisition by a few seconds.
  if (state.countdownEnabled) {
    setState({ countdownMs: COUNTDOWN_DURATION_MS });
    const completed = await runCountdown();
    if (!completed) {
      // User cancelled mid-countdown (or status otherwise moved away from
      // "starting"); resetState was already invoked by stopRecording.
      return;
    }
  }

  let streamId: string;
  try {
    streamId = await getMediaStreamIdAsync(tab.id);
  } catch (err) {
    setError(`Could not get tab media stream: ${formatErr(err)}`);
    return;
  }

  if (!streamId) {
    setError("Tab capture was denied.");
    return;
  }

  try {
    await ensureOffscreen();
  } catch (err) {
    setError(`Could not create offscreen document: ${formatErr(err)}`);
    return;
  }

  try {
    await sendToOffscreen({
      type: "OFFSCREEN_START",
      streamId,
      includeAudio,
      includeMic,
    });
  } catch (err) {
    setError(`Failed to message offscreen recorder: ${formatErr(err)}`);
  }
}

async function stopRecording(): Promise<void> {
  // Allow stopping during the pre-recording countdown.
  if (state.status === "starting" && state.countdownMs !== null) {
    resetState();
    return;
  }
  if (state.status !== "recording" && state.status !== "paused") return;
  setState({ status: "processing" });
  try {
    await sendToOffscreen({ type: "OFFSCREEN_STOP" });
  } catch (err) {
    setError(`Failed to stop recorder: ${formatErr(err)}`);
  }
}

async function pauseRecording(): Promise<void> {
  if (state.status !== "recording") return;
  try {
    await sendToOffscreen({ type: "OFFSCREEN_PAUSE" });
  } catch (err) {
    setError(`Failed to pause recorder: ${formatErr(err)}`);
  }
}

async function resumeRecording(): Promise<void> {
  if (state.status !== "paused") return;
  try {
    await sendToOffscreen({ type: "OFFSCREEN_RESUME" });
  } catch (err) {
    setError(`Failed to resume recorder: ${formatErr(err)}`);
  }
}

// ---------------------------------------------------------------------------
// Download finished blob
// ---------------------------------------------------------------------------

async function downloadFinishedRecording(blobUrl: string): Promise<void> {
  const filename = buildFilename(state.tabTitle);
  try {
    await chrome.downloads.download({
      url: blobUrl,
      filename,
      saveAs: false,
    });
  } catch (err) {
    setError(`Download failed: ${formatErr(err)}`);
    return;
  } finally {
    // The blob: URL was created in the offscreen document; closing the
    // document below will revoke it implicitly, but we ask offscreen to
    // revoke first to free memory promptly.
    await closeOffscreen();
  }
  resetState();
}

// ---------------------------------------------------------------------------
// Message routing
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
  // Popup → SW (typed as PopupMessage).
  const msg = raw as PopupMessage | OffscreenToBackground;

  switch (msg.type) {
    case "GET_STATE": {
      const res: PopupResponse = { ok: true, state };
      sendResponse(res);
      return false;
    }

    case "START_RECORDING": {
      void startRecording(msg.includeAudio, msg.includeMic).then(() => {
        sendResponse({ ok: true, state } satisfies PopupResponse);
      });
      return true;
    }

    case "SET_PREFERENCES": {
      const next: Partial<RecorderState> = {};
      if (typeof msg.includeAudio === "boolean") {
        next.includeAudio = msg.includeAudio;
      }
      if (typeof msg.includeMic === "boolean") {
        next.includeMic = msg.includeMic;
      }
      if (typeof msg.countdownEnabled === "boolean") {
        next.countdownEnabled = msg.countdownEnabled;
      }
      if (Object.keys(next).length > 0) {
        setState(next);
        void savePreferences();
      }
      sendResponse({ ok: true, state } satisfies PopupResponse);
      return false;
    }

    case "STOP_RECORDING": {
      void stopRecording().then(() => {
        sendResponse({ ok: true, state } satisfies PopupResponse);
      });
      return true;
    }

    case "PAUSE_RECORDING": {
      void pauseRecording().then(() => {
        sendResponse({ ok: true, state } satisfies PopupResponse);
      });
      return true;
    }

    case "RESUME_RECORDING": {
      void resumeRecording().then(() => {
        sendResponse({ ok: true, state } satisfies PopupResponse);
      });
      return true;
    }

    case "CLEAR_ERROR": {
      if (state.status === "error") resetState();
      else setState({ error: null });
      sendResponse({ ok: true, state } satisfies PopupResponse);
      return false;
    }

    // ---- Offscreen → SW ----
    case "OFFSCREEN_READY": {
      // Nothing to do — offscreen wires up listeners on load.
      return false;
    }
    case "OFFSCREEN_STARTED": {
      setState({
        status: "recording",
        startedAt: Date.now(),
        pausedAccumMs: 0,
        pauseStartedAt: null,
      });
      return false;
    }
    case "OFFSCREEN_PAUSED": {
      setState({
        status: "paused",
        pauseStartedAt: Date.now(),
      });
      return false;
    }
    case "OFFSCREEN_RESUMED": {
      const pausedFor =
        state.pauseStartedAt !== null ? Date.now() - state.pauseStartedAt : 0;
      setState({
        status: "recording",
        pauseStartedAt: null,
        pausedAccumMs: state.pausedAccumMs + pausedFor,
      });
      return false;
    }
    case "OFFSCREEN_FINISHED": {
      void downloadFinishedRecording(msg.blobUrl);
      return false;
    }
    case "OFFSCREEN_WARNING": {
      // Recording keeps going; just surface the message in the popup.
      console.warn("[TabRec]", msg.warning);
      setState({ error: msg.warning });
      return false;
    }
    case "OFFSCREEN_ERROR": {
      setError(msg.error);
      void closeOffscreen();
      return false;
    }

    default:
      return false;
  }
});

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-recording") {
    if (state.status === "idle" || state.status === "error") {
      await startRecording(state.includeAudio, state.includeMic);
    } else if (
      state.status === "recording" ||
      state.status === "paused" ||
      (state.status === "starting" && state.countdownMs !== null)
    ) {
      await stopRecording();
    }
  } else if (command === "toggle-pause") {
    if (state.status === "recording") await pauseRecording();
    else if (state.status === "paused") await resumeRecording();
  }
});

// ---------------------------------------------------------------------------
// Tab lifecycle: stop if the captured tab disappears.
// ---------------------------------------------------------------------------

chrome.tabs.onRemoved.addListener((tabId) => {
  if (state.tabId === tabId && (state.status === "recording" || state.status === "paused")) {
    void stopRecording();
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Promise wrapper around `chrome.tabCapture.getMediaStreamId`. Some @types/chrome
 * versions only expose the callback overload, so we wrap it manually.
 */
function getMediaStreamIdAsync(targetTabId: number): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      chrome.tabCapture.getMediaStreamId({ targetTabId }, (streamId) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) reject(new Error(lastError.message));
        else resolve(streamId);
      });
    } catch (err) {
      reject(err);
    }
  });
}

function formatErr(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

// On worker startup, push current state to anyone listening.
void broadcastState();
