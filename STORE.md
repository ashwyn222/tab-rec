# TabRec — Chrome Web Store listing

Copy/paste-ready content for the developer dashboard. Anything in `<>` is
yours to fill in (e.g. support email, store URL).

> **Heads up:** extensions that use `tabCapture` get a slower, stricter
> review pass than typical extensions. Expect 1–7 days for the first
> submission. Make sure the **Permission justifications** section below is
> filled in or the reviewer will bounce it.

---

## 1. Build the upload artifact

```bash
npm install
npm run package
```

This produces `tabrec-<version>.zip` at the repo root with `.map` files
excluded. Upload that zip on the **Package** tab.

Bump `manifest.json` `version` (and ideally `package.json` `version`) for
every submission — the store rejects re-uploads of the same version.

---

## 2. Store listing fields

### Name
```
TabRec — Local Tab Recorder
```

### Summary  *(132 chars max)*
```
Privacy-first tab recorder. Capture any tab as a local .webm in one click — no login, no cloud upload, nothing leaves your device.
```

### Category
`Productivity`

### Language
`English`

### Detailed description
```
TabRec is a lightweight, privacy-first screen recorder that captures the
current Chrome tab to a local .webm file. There is no login, no cloud
upload, no analytics, and no time limit.

Features
• Record video of the active tab with one click
• Optional tab-audio capture (toggle in the popup)
• Pause / resume mid-recording
• Optional 3-second countdown before recording starts
• Live elapsed timer that keeps running even if you close the popup
• Auto-downloads to your Downloads folder when you stop, named:
    <tab-title>_<YYYY-MM-DD_HH-mm-ss>.webm
• Keyboard shortcuts:
    Alt+Shift+R  Start / Stop
    Alt+Shift+P  Pause / Resume

Privacy
• Recordings never leave your computer.
• TabRec makes zero network requests.
• No accounts, no tracking, no telemetry.
• Source available on request.

Limitations
• Chrome restricts capturing internal pages (chrome://, the Web Store,
  chrome-extension://) — TabRec will tell you to switch to an http(s) tab.
• Output is .webm. To convert: `ffmpeg -i recording.webm recording.mp4`.

If you need MP4, want longer recordings, or need to record a whole window
or specific region, please file an issue at <repo URL>.
```

### Single-purpose statement
*(One sentence — Chrome enforces this.)*
```
TabRec records the user's currently active browser tab to a local .webm file.
```

---

## 3. Permission justifications

The dashboard asks for a one-line justification per permission. These are
the ones a reviewer will accept for TabRec:

| Permission     | Justification |
| -------------- | ------------- |
| `tabCapture`   | Required to capture the active tab's audio and video — this is the extension's core function. |
| `downloads`    | Required to save the finished recording to the user's Downloads folder without any cloud round-trip. |
| `tabs`         | Required to read the captured tab's title so the saved file can be named after it. |
| `activeTab`    | Required so the user grants TabRec access to the current tab on click, scoping recording to the tab they explicitly chose. |
| `offscreen`    | Required to host the MediaRecorder in a hidden document so recording continues after the popup closes. |
| `storage`      | Used only to persist the user's local toggle preferences (audio capture, countdown). No data is transmitted. |
| `commands`     | Required to register the keyboard shortcuts shown in the popup (Alt+Shift+R, Alt+Shift+P). |

No host permissions are requested. No remote code is loaded.

---

## 4. Privacy practices

These are the exact answers for the **Privacy practices** form. Every
"Do you handle X data?" should be answered **No** for TabRec.

| Question | Answer |
| -------- | ------ |
| Personally identifiable information | **No** |
| Health information | **No** |
| Financial and payment information | **No** |
| Authentication information | **No** |
| Personal communications | **No** |
| Location | **No** |
| Web history | **No** |
| User activity | **No** |
| Website content | **No** *(recordings are created on-device and downloaded directly to the user's local filesystem; they are never read, transmitted, or stored by the extension)* |

### Required certifications (check all)
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases.
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Privacy policy URL
Chrome requires a privacy policy URL because TabRec uses sensitive
permissions (`tabCapture`, `tabs`). Even though TabRec collects nothing,
you still need a published page that says so. A minimal one is fine —
example text in `PRIVACY_POLICY.md` of this repo (TODO: publish it as a
GitHub Pages / Notion / personal-site URL and paste that here).

---

## 5. Assets

| Asset                  | Required           | Spec                       |
| ---------------------- | ------------------ | -------------------------- |
| Icon (already in repo) | ✅                 | 128×128 PNG (in `dist/icons/icon-128.png`, generated at build) |
| Screenshots           | ✅ at least one    | 1280×800 or 640×400 PNG/JPEG |
| Small promo tile       | optional           | 440×280 PNG/JPEG           |
| Marquee promo tile     | optional           | 1400×560 PNG/JPEG          |

Screenshot ideas for TabRec (one each is enough to start):
1. Popup in idle state showing the Start button + settings.
2. Popup mid-recording with the timer ticking and Stop button.
3. The countdown overlay (the big "3 / 2 / 1").

Take them at the popup's actual size (340 px wide) and pad against a
neutral backdrop in any image editor to hit 1280×800.

---

## 6. Reviewer notes (paste in the "Notes for reviewer" textbox)

```
TabRec records the active Chrome tab to a local .webm file using the
tabCapture API. To test:

1. Navigate to any normal http(s) page (e.g. https://example.com).
2. Click the TabRec icon → click "Start recording".
3. Wait a few seconds, then click "Stop recording".
4. The .webm file downloads to the default Downloads folder, named
   after the tab title and timestamp.

The MediaRecorder lives in an offscreen document so recording survives
the popup being closed. The extension makes zero network requests and
collects no user data.
```

---

## 7. Versioning + updates

- Bump `version` in **both** `manifest.json` (canonical) and
  `package.json` (kept in sync as a courtesy) before every store upload.
- Use semver: bug fix → patch, new feature → minor, breaking change → major.
- After upload, your extension goes to **Pending review**. You can keep
  developing on a higher version while the previous one is in review.

---

## 8. Common rejection reasons (and how TabRec sidesteps them)

- **"Permissions are too broad."** Each permission listed above is
  justified by a single feature. We don't request host permissions or
  `<all_urls>`.
- **"Single-purpose violation."** TabRec does one thing: record the
  active tab. The single-purpose statement matches the description.
- **"Privacy disclosure missing."** The privacy practices form (above)
  must be filled in *and* a privacy policy URL must be supplied because
  `tabCapture` counts as sensitive.
- **"Remote code execution."** None — everything ships in the bundle.
  Vite's source maps are excluded from the upload zip.
