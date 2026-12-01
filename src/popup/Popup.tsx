import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  initialState,
  isStateBroadcast,
  type PopupMessage,
  type PopupResponse,
  type RecorderState,
  type RecorderStatus,
} from "../recorder/types";
import { elapsedMs, formatElapsed } from "../utils/time";

async function send(message: PopupMessage): Promise<RecorderState | null> {
  try {
    const res = (await chrome.runtime.sendMessage(message)) as
      | PopupResponse
      | undefined;
    if (res && "ok" in res && res.ok) return res.state;
    return null;
  } catch (err) {
    console.error("[TabRec popup] message failed", err);
    return null;
  }
}

export function Popup() {
  const [state, setState] = useState<RecorderState>(initialState);
  const [now, setNow] = useState<number>(Date.now());
  const [busy, setBusy] = useState(false);
  const tickRef = useRef<number | null>(null);

  // Pull initial state and listen for broadcasts.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const s = await send({ type: "GET_STATE" });
      if (!cancelled && s) setState(s);
    })();

    const onMessage = (msg: unknown) => {
      if (isStateBroadcast(msg)) setState(msg.state);
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      cancelled = true;
      chrome.runtime.onMessage.removeListener(onMessage);
    };
  }, []);

  // Tick the timer while recording.
  useEffect(() => {
    if (state.status === "recording") {
      tickRef.current = window.setInterval(() => setNow(Date.now()), 250);
    } else if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    return () => {
      if (tickRef.current !== null) window.clearInterval(tickRef.current);
    };
  }, [state.status]);

  const elapsed = useMemo(() => elapsedMs(state, now), [state, now]);

  const onStartStop = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    if (state.status === "idle" || state.status === "error") {
      const next = await send({
        type: "START_RECORDING",
        includeAudio: state.includeAudio,
        includeMic: state.includeMic,
      });
      if (next) setState(next);
    } else if (state.status === "recording" || state.status === "paused") {
      const next = await send({ type: "STOP_RECORDING" });
      if (next) setState(next);
    }
    setBusy(false);
  }, [state.status, state.includeAudio, state.includeMic, busy]);

  const onPauseResume = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    if (state.status === "recording") {
      const next = await send({ type: "PAUSE_RECORDING" });
      if (next) setState(next);
    } else if (state.status === "paused") {
      const next = await send({ type: "RESUME_RECORDING" });
      if (next) setState(next);
    }
    setBusy(false);
  }, [state.status, busy]);

  const onAudioToggle = useCallback((next: boolean) => {
    // Optimistic update; the SW persists it via SET_PREFERENCES.
    setState((prev) => ({ ...prev, includeAudio: next }));
    void send({ type: "SET_PREFERENCES", includeAudio: next });
  }, []);

  // Microphone: switching it on needs the permission on the extension origin.
  // If it is not granted yet, open mic-permission.html in a tab (the popup
  // would close under Chrome's prompt); that page turns the preference on.
  const [micPermission, setMicPermission] = useState<PermissionState | null>(null);
  useEffect(() => {
    let status: PermissionStatus | null = null;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s;
        setMicPermission(s.state);
        s.onchange = () => setMicPermission(s.state);
      })
      .catch(() => setMicPermission(null));
    return () => {
      if (status) status.onchange = null;
    };
  }, []);

  const onMicToggle = useCallback(
    async (next: boolean) => {
      if (next && micPermission !== "granted") {
        const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.tabs.create({
          url: chrome.runtime.getURL("mic-permission.html"),
          openerTabId: current?.id,
          index: current ? current.index + 1 : undefined,
        });
        return;
      }
      setState((prev) => ({ ...prev, includeMic: next }));
      void send({ type: "SET_PREFERENCES", includeMic: next });
    },
    [micPermission],
  );

  const onCountdownToggle = useCallback((next: boolean) => {
    setState((prev) => ({ ...prev, countdownEnabled: next }));
    void send({ type: "SET_PREFERENCES", countdownEnabled: next });
  }, []);

  const onDismissError = useCallback(async () => {
    const next = await send({ type: "CLEAR_ERROR" });
    if (next) setState(next);
  }, []);

  const isPaused = state.status === "paused";
  const isStarting = state.status === "starting";
  const isProcessing = state.status === "processing";
  const isLive = state.status === "recording" || isPaused;
  const inCountdown = isStarting && state.countdownMs !== null;
  const settingsLocked = isLive || isStarting || isProcessing;

  return (
    <div className="flex flex-col bg-gradient-to-b from-slate-950 to-slate-900 px-5 py-4 min-h-[380px]">
      <Header status={state.status} />

      <div className="mt-4 flex flex-col items-center justify-center rounded-xl bg-slate-900/60 border border-slate-800 py-5 shadow-soft">
        {inCountdown ? (
          <div className="font-mono text-5xl font-semibold tabular-nums tracking-tight text-brand-300">
            {Math.max(1, Math.ceil((state.countdownMs ?? 0) / 1000))}
          </div>
        ) : (
          <div className="font-mono text-4xl tabular-nums tracking-tight text-slate-50">
            {formatElapsed(elapsed)}
          </div>
        )}
        <div className="mt-1 text-xs text-slate-400">
          {inCountdown
            ? "Recording starts in…"
            : labelForStatus(state.status)}
        </div>
      </div>

      {state.error && (
        <ErrorBanner message={state.error} onDismiss={onDismissError} />
      )}

      <div className="mt-4 flex flex-col gap-2">
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium text-slate-100">Tab audio</span>
            <span className="text-[11px] text-slate-400">
              {settingsLocked
                ? "Locked while recording"
                : "Capture sound from this tab"}
            </span>
          </div>
          <Toggle
            checked={state.includeAudio}
            disabled={settingsLocked}
            onChange={onAudioToggle}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium text-slate-100">Microphone</span>
            <span className="text-[11px] text-slate-400">
              {settingsLocked
                ? "Locked while recording"
                : micPermission === "denied"
                  ? "Blocked: switch on to see how to allow it"
                  : state.includeMic && micPermission !== "granted"
                    ? "Permission needed: switch off and on"
                    : "Mix your voice with the tab"}
            </span>
          </div>
          <Toggle
            checked={state.includeMic}
            disabled={settingsLocked}
            onChange={(next) => void onMicToggle(next)}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium text-slate-100">Countdown</span>
            <span className="text-[11px] text-slate-400">
              {settingsLocked
                ? "Locked while recording"
                : "3-second pause before capture begins"}
            </span>
          </div>
          <Toggle
            checked={state.countdownEnabled}
            disabled={settingsLocked}
            onChange={onCountdownToggle}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-2">
        <PrimaryButton
          status={state.status}
          inCountdown={inCountdown}
          busy={busy || (isStarting && !inCountdown) || isProcessing}
          onClick={onStartStop}
        />
        <SecondaryButton
          status={state.status}
          busy={busy}
          onClick={onPauseResume}
        />
      </div>

      <ShortcutsHint />

      <div className="mt-2 text-center text-[11px] leading-snug text-slate-500">
        Recorded locally. Nothing leaves your device.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Subcomponents
// ---------------------------------------------------------------------------

function Header({ status }: { status: RecorderStatus }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <Logo />
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold text-slate-50">TabRec</span>
          <span className="text-[10px] uppercase tracking-wider text-slate-500">
            tab recorder
          </span>
        </div>
      </div>
      <StatusBadge status={status} />
    </div>
  );
}

function Logo() {
  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/90 shadow-soft">
      <span className="block h-3 w-3 rounded-full bg-white" />
    </div>
  );
}

function StatusBadge({ status }: { status: RecorderStatus }) {
  const cfg = badgeConfig(status);
  return (
    <div
      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} />
      {cfg.label}
    </div>
  );
}

function badgeConfig(status: RecorderStatus): {
  label: string;
  className: string;
  dotClass: string;
} {
  switch (status) {
    case "recording":
      return {
        label: "Recording",
        className: "border-red-500/40 bg-red-500/10 text-red-300",
        dotClass: "bg-red-500 pulse-dot",
      };
    case "paused":
      return {
        label: "Paused",
        className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
        dotClass: "bg-amber-400",
      };
    case "starting":
      return {
        label: "Starting",
        className: "border-brand-400/40 bg-brand-500/10 text-brand-200",
        dotClass: "bg-brand-400 pulse-dot",
      };
    case "processing":
      return {
        label: "Saving",
        className: "border-brand-400/40 bg-brand-500/10 text-brand-200",
        dotClass: "bg-brand-400 pulse-dot",
      };
    case "error":
      return {
        label: "Error",
        className: "border-red-500/40 bg-red-500/10 text-red-300",
        dotClass: "bg-red-500",
      };
    case "idle":
    default:
      return {
        label: "Idle",
        className: "border-slate-700 bg-slate-800/40 text-slate-300",
        dotClass: "bg-slate-500",
      };
  }
}

function labelForStatus(status: RecorderStatus): string {
  switch (status) {
    case "recording":
      return "Recording in progress";
    case "paused":
      return "Recording paused";
    case "starting":
      return "Acquiring tab stream…";
    case "processing":
      return "Saving file…";
    case "error":
      return "Something went wrong";
    case "idle":
    default:
      return "Ready when you are";
  }
}

function PrimaryButton({
  status,
  inCountdown,
  busy,
  onClick,
}: {
  status: RecorderStatus;
  inCountdown: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  const isLive = status === "recording" || status === "paused";
  const showStopStyle = isLive || inCountdown;
  const base =
    "h-10 w-full rounded-lg text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60";
  const cls = showStopStyle
    ? `${base} bg-red-600 hover:bg-red-500 text-white`
    : `${base} bg-brand-600 hover:bg-brand-500 text-white`;

  let label: string;
  if (inCountdown) label = "Cancel";
  else if (isLive) label = "Stop recording";
  else if (status === "starting") label = "Starting…";
  else if (status === "processing") label = "Saving…";
  else label = "Start recording";

  return (
    <button type="button" className={cls} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
}

function SecondaryButton({
  status,
  busy,
  onClick,
}: {
  status: RecorderStatus;
  busy: boolean;
  onClick: () => void;
}) {
  const isPaused = status === "paused";
  const isRecording = status === "recording";
  const disabled = busy || (!isPaused && !isRecording);
  const label = isPaused ? "Resume" : "Pause";
  return (
    <button
      type="button"
      className="h-9 w-full rounded-lg border border-slate-700 bg-slate-900/40 text-sm font-medium text-slate-200 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function Toggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? "bg-brand-600" : "bg-slate-700"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[12px] text-red-200">
      <span className="leading-snug">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded px-1 text-red-300 hover:text-white"
        aria-label="Dismiss error"
      >
        ✕
      </button>
    </div>
  );
}

function ShortcutsHint() {
  const [bindings, setBindings] = useState<{
    toggleRecording: string | null;
    togglePause: string | null;
  }>({ toggleRecording: null, togglePause: null });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const cmds = await chrome.commands.getAll();
        if (cancelled) return;
        const find = (name: string) =>
          cmds.find((c) => c.name === name)?.shortcut?.trim() || null;
        setBindings({
          toggleRecording: find("toggle-recording"),
          togglePause: find("toggle-pause"),
        });
      } catch (err) {
        console.warn("[TabRec] commands.getAll failed", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mt-4 rounded-md border border-slate-800 bg-slate-900/30 px-3 py-2">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Shortcuts
      </span>
      <div className="mt-1.5 flex flex-col gap-1 text-[11px] text-slate-400">
        <ShortcutRow
          label="Start / Stop"
          binding={bindings.toggleRecording}
        />
        <ShortcutRow label="Pause / Resume" binding={bindings.togglePause} />
      </div>
    </div>
  );
}

function ShortcutRow({
  label,
  binding,
}: {
  label: string;
  binding: string | null;
}) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      {binding ? (
        <Kbd value={binding} />
      ) : (
        <span className="text-slate-500 italic">unbound</span>
      )}
    </div>
  );
}

function Kbd({ value }: { value: string }) {
  // chrome.commands returns either symbol form ("⌘⇧R" on macOS) or
  // text form ("Ctrl+Shift+R"); split it into individual key chips.
  const tokens = value.includes("+") ? value.split("+") : Array.from(value);
  return (
    <span className="flex items-center gap-1">
      {tokens.map((tok, i) => (
        <kbd
          key={`${tok}-${i}`}
          className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-200"
        >
          {tok}
        </kbd>
      ))}
    </span>
  );
}
