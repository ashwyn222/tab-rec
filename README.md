# TabRec

A lightweight, privacy-first Chrome extension that records the **active tab** locally as a `.webm` file.

- No login
- No cloud upload
- No tracking, no analytics
- No time limit
- Files are saved straight to your Downloads folder

Built with React + TypeScript + Vite + Tailwind on Manifest V3.

---

## Features

- Record video of the current tab using `chrome.tabCapture`
- Optional tab-audio capture (toggle in the popup)
- Optional microphone (toggle in the popup): your voice is mixed with the tab
  audio into the same `.webm`. The first time, a small extension page asks
  Chrome for the microphone once; the tab stays audible and the mic is never
  played back, so there is no echo
- Start / Stop and Pause / Resume controls
- Live elapsed timer that survives popup close
- Auto-download when you stop, with filename
  `<sanitized-tab-title>_<YYYY-MM-DD_HH-mm-ss>.webm`
- The audio toggle is remembered across sessions
- Keyboard shortcuts (chosen to avoid Chrome's reserved bindings):
  - `Alt+Shift+R` — Start / Stop
  - `Alt+Shift+P` — Pause / Resume

---

## Setup

Requires Node.js 18+ and Chrome 116+.

```bash
npm install
npm run build
```

The extension is emitted to `dist/`.

For iterative development:

```bash
npm run dev
```

This rebuilds `dist/` on every change. Reload the unpacked extension from
`chrome://extensions` after each rebuild (Chrome does not hot-reload MV3
service workers).

---

## Load the unpacked extension

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked**.
5. Select the generated `dist/` folder.
6. Pin the TabRec icon from the puzzle-piece menu so the popup is one click away.

---

## How it works

```
┌────────┐   sendMessage    ┌────────────────────┐  postMessage   ┌─────────────┐
│ Popup  │ ───────────────► │ Service Worker     │ ─────────────► │ Offscreen   │
│ React  │ ◄─────────────── │ (state machine)    │ ◄───────────── │ MediaRecorder│
└────────┘   STATE_UPDATE   └────────────────────┘  OFFSCREEN_*   └─────────────┘
```

- The **service worker** owns the recorder state machine. Recording state
  survives the popup being closed.
- An **offscreen document** hosts the actual `MediaRecorder`. The service
  worker requests a tab-capture stream id via
  `chrome.tabCapture.getMediaStreamId()` and forwards it; the offscreen
  document calls `getUserMedia` with `chromeMediaSource: "tab"` to attach
  the stream.
- When the user stops, the offscreen document creates a `Blob` URL and the
  service worker hands it to `chrome.downloads.download()`.

---

## Permissions

Each permission requested in `manifest.json` is the minimum needed to make
the corresponding feature work:

| Permission   | Why TabRec needs it                                                               |
| ------------ | --------------------------------------------------------------------------------- |
| `tabCapture` | Capture the audio + video of the active tab (the entire feature).                  |
| `downloads`  | Save the finished `.webm` file locally without any cloud round-trip.               |
| `tabs`       | Read the active tab's title, used to build the download filename.                  |
| `activeTab`  | Grant a one-time capture permission for the current tab when the user clicks Start.|
| `offscreen`  | Run the `MediaRecorder` in a hidden document so recording survives popup closes.   |
| `storage`    | Persist the user's audio-capture preference across sessions.                       |
| `commands`   | Bind the `Ctrl+Shift+R` / `Ctrl+Shift+P` keyboard shortcuts.                       |

No host permissions are requested. TabRec never makes network requests.

The microphone is not a manifest permission: it is asked at runtime by Chrome
(`getUserMedia`), only when the user turns the Microphone toggle on, and can be
revoked at any time in the extension's site settings.

---

## Known browser limitations

- **`chrome://`, the Chrome Web Store, and `chrome-extension://` pages
  cannot be captured.** This is a Chromium policy, not a TabRec limitation.
  Switch to a normal `http(s)` tab.
- **The capturing tab must stay open.** If you close it the recording stops
  and saves what was captured up to that point.
- **Want different shortcuts?** Visit `chrome://extensions/shortcuts` to
  rebind. Chrome reserves a handful of combos (e.g. `Ctrl+Shift+R` /
  `Cmd+Shift+R` for hard reload), so avoid those when picking your own.
- **Output is `.webm`** (VP9 or VP8 with Opus audio). Chrome's MP4 path
  through `MediaRecorder` is unreliable for tab capture (the encoder
  rejects many real tab streams), so TabRec deliberately sticks to WebM.
  To convert, use ffmpeg:

  ```bash
  ffmpeg -i recording.webm recording.mp4
  ```
- **Tab audio playback** is preserved by patching the captured audio track
  back to `AudioContext.destination`. If you mute the tab, the recording
  is silent too — that's intentional.
- The first time you record a particular tab in a session you may see a
  brief permission flash; that's the `activeTab` grant kicking in.

---

## Project layout

```
tabrec/
├── popup.html               # popup entry HTML
├── offscreen.html           # offscreen entry HTML
├── public/icons/            # generated PNG icons (created by scripts/generate-icons.mjs)
├── scripts/generate-icons.mjs
├── src/
│   ├── manifest.json
│   ├── background/service-worker.ts
│   ├── offscreen/offscreen.ts
│   ├── popup/{Popup.tsx,main.tsx,index.css}
│   ├── recorder/types.ts
│   └── utils/{filename.ts,time.ts}
├── tailwind.config.ts
├── postcss.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## License

MIT.


