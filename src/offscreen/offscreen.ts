// Offscreen document: hosts the MediaRecorder for tab capture.
//
// The service worker cannot use getUserMedia directly, so it forwards a
// tabCapture stream id here. We attach a MediaRecorder, collect chunks,
// and hand back a blob: URL for the SW to download.

import type {
  BackgroundToOffscreen,
  OffscreenToBackground,
} from "../recorder/types";

interface RecorderHandles {
  recorder: MediaRecorder;
  /** Tab capture stream (video + optional tab audio). */
  stream: MediaStream;
  /** Microphone stream, when the mic is on. */
  micStream: MediaStream | null;
  audioCtx: AudioContext | null;
  chunks: Blob[];
  startedAt: number;
  pausedAccumMs: number;
  pauseStartedAt: number | null;
  mimeType: string;
}

let active: RecorderHandles | null = null;

// ---------------------------------------------------------------------------
// Pick the best supported WebM codec.
// ---------------------------------------------------------------------------

const WEBM_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

function pickMimeType(): string | null {
  for (const t of WEBM_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Messaging helpers
// ---------------------------------------------------------------------------

function send(msg: OffscreenToBackground): void {
  chrome.runtime.sendMessage(msg).catch(() => {
    // SW may have just woken up; ignore.
  });
}

// ---------------------------------------------------------------------------
// Start / Stop / Pause / Resume
// ---------------------------------------------------------------------------

/**
 * Open the microphone. Echo cancellation stays on so the tab audio coming out
 * of the speakers is not recorded twice. Permission is granted once on the
 * extension origin through mic-permission.html; an offscreen document cannot
 * show the prompt itself.
 */
async function openMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    send({
      type: "OFFSCREEN_WARNING",
      warning:
        name === "NotAllowedError"
          ? "Microphone permission missing: recording the tab only. Turn the Microphone toggle off and on to grant it."
          : `Microphone unavailable (${formatErr(err)}): recording the tab only.`,
    });
    return null;
  }
}

async function startCapture(
  streamId: string,
  includeAudio: boolean,
  includeMic: boolean,
): Promise<void> {
  if (active) {
    send({ type: "OFFSCREEN_ERROR", error: "Recorder already running." });
    return;
  }

  const mimeType = pickMimeType();
  if (!mimeType) {
    send({
      type: "OFFSCREEN_ERROR",
      error: "MediaRecorder does not support webm in this browser.",
    });
    return;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: includeAudio
        ? ({
            mandatory: {
              chromeMediaSource: "tab",
              chromeMediaSourceId: streamId,
            },
          } as unknown as MediaTrackConstraints)
        : false,
      video: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      } as unknown as MediaTrackConstraints,
    });
  } catch (err) {
    send({
      type: "OFFSCREEN_ERROR",
      error: `getUserMedia failed: ${formatErr(err)}`,
    });
    return;
  }

  const micStream = includeMic ? await openMic() : null;
  const hasTabAudio = includeAudio && stream.getAudioTracks().length > 0;

  // Web Audio graph:
  //   tab audio -> speakers (capturing a tab mutes it otherwise)
  //   tab audio -> mix
  //   mic       -> mix        (never to the speakers: that would echo)
  // The recorder gets the tab video plus the single mixed audio track.
  let audioCtx: AudioContext | null = null;
  let recordStream = stream;
  if (hasTabAudio || micStream) {
    try {
      audioCtx = new AudioContext();
      const mix = audioCtx.createMediaStreamDestination();
      if (hasTabAudio) {
        const tab = audioCtx.createMediaStreamSource(stream);
        tab.connect(audioCtx.destination);
        tab.connect(mix);
      }
      if (micStream) {
        audioCtx.createMediaStreamSource(micStream).connect(mix);
      }
      recordStream = new MediaStream([
        ...stream.getVideoTracks(),
        ...mix.stream.getAudioTracks(),
      ]);
    } catch (err) {
      console.warn("[TabRec] could not build the audio mix", err);
    }
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(recordStream, { mimeType });
  } catch (err) {
    stopAllTracks(stream);
    if (micStream) stopAllTracks(micStream);
    audioCtx?.close().catch(() => {});
    send({
      type: "OFFSCREEN_ERROR",
      error: `Could not create MediaRecorder: ${formatErr(err)}`,
    });
    return;
  }

  const handles: RecorderHandles = {
    recorder,
    stream,
    micStream,
    audioCtx,
    chunks: [],
    startedAt: Date.now(),
    pausedAccumMs: 0,
    pauseStartedAt: null,
    mimeType,
  };
  active = handles;

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) handles.chunks.push(event.data);
  };

  recorder.onerror = (event: Event) => {
    const err = (event as unknown as { error?: { message?: string } }).error;
    send({
      type: "OFFSCREEN_ERROR",
      error: `MediaRecorder error: ${err?.message ?? "unknown"}`,
    });
    cleanup();
  };

  recorder.onstop = () => {
    finishRecording(handles);
  };

  // If the user revokes the capture (e.g. closes the tab), the video track
  // ends — bail out cleanly.
  const videoTrack = stream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.addEventListener("ended", () => {
      if (active && active.recorder.state !== "inactive") {
        try {
          active.recorder.stop();
        } catch {
          /* ignore */
        }
      }
    });
  }

  try {
    // Emit a chunk every second so partial data isn't lost on crashes.
    recorder.start(1000);
    send({ type: "OFFSCREEN_STARTED" });
  } catch (err) {
    cleanup();
    send({
      type: "OFFSCREEN_ERROR",
      error: `MediaRecorder.start failed: ${formatErr(err)}`,
    });
  }
}

function pauseCapture(): void {
  if (!active) return;
  if (active.recorder.state !== "recording") return;
  try {
    active.recorder.pause();
    active.pauseStartedAt = Date.now();
    send({ type: "OFFSCREEN_PAUSED" });
  } catch (err) {
    send({ type: "OFFSCREEN_ERROR", error: `Pause failed: ${formatErr(err)}` });
  }
}

function resumeCapture(): void {
  if (!active) return;
  if (active.recorder.state !== "paused") return;
  try {
    active.recorder.resume();
    if (active.pauseStartedAt !== null) {
      active.pausedAccumMs += Date.now() - active.pauseStartedAt;
      active.pauseStartedAt = null;
    }
    send({ type: "OFFSCREEN_RESUMED" });
  } catch (err) {
    send({ type: "OFFSCREEN_ERROR", error: `Resume failed: ${formatErr(err)}` });
  }
}

function stopCapture(): void {
  if (!active) return;
  if (active.recorder.state === "inactive") {
    finishRecording(active);
    return;
  }
  try {
    active.recorder.stop();
  } catch (err) {
    send({ type: "OFFSCREEN_ERROR", error: `Stop failed: ${formatErr(err)}` });
    cleanup();
  }
}

function finishRecording(handles: RecorderHandles): void {
  if (active && active !== handles) return;
  active = null;

  const pausedNow =
    handles.pauseStartedAt !== null ? Date.now() - handles.pauseStartedAt : 0;
  const durationMs = Math.max(
    0,
    Date.now() - handles.startedAt - handles.pausedAccumMs - pausedNow,
  );

  const blob = new Blob(handles.chunks, {
    type: handles.mimeType || "video/webm",
  });
  const blobUrl = URL.createObjectURL(blob);

  send({
    type: "OFFSCREEN_FINISHED",
    blobUrl,
    mimeType: blob.type,
    sizeBytes: blob.size,
    durationMs,
  });

  stopAllTracks(handles.stream);
  if (handles.micStream) stopAllTracks(handles.micStream);
  handles.audioCtx?.close().catch(() => {});
}

function cleanup(): void {
  if (!active) return;
  stopAllTracks(active.stream);
  if (active.micStream) stopAllTracks(active.micStream);
  active.audioCtx?.close().catch(() => {});
  active = null;
}

function stopAllTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* ignore */
    }
  }
}

function formatErr(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return String(err);
}

// ---------------------------------------------------------------------------
// Receive commands from the service worker.
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
  const msg = raw as BackgroundToOffscreen;
  switch (msg.type) {
    case "OFFSCREEN_START":
      void startCapture(msg.streamId, msg.includeAudio, msg.includeMic).then(() => {
        sendResponse({ ok: true });
      });
      return true;
    case "OFFSCREEN_STOP":
      stopCapture();
      sendResponse({ ok: true });
      return false;
    case "OFFSCREEN_PAUSE":
      pauseCapture();
      sendResponse({ ok: true });
      return false;
    case "OFFSCREEN_RESUME":
      resumeCapture();
      sendResponse({ ok: true });
      return false;
    default:
      return false;
  }
});

send({ type: "OFFSCREEN_READY" });
