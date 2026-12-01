# TabRec Privacy Policy

_Last updated: <DATE>_

TabRec is a Chrome extension that records the user's active browser tab
to a local `.webm` file.

## What we collect

**Nothing.** TabRec does not collect, transmit, sell, or share any
personal information, browsing data, recording content, telemetry, or
analytics. It makes no network requests of any kind.

## How recordings are stored

Recordings are created entirely on your device using Chrome's built-in
`MediaRecorder` API and saved directly to your Downloads folder via the
`chrome.downloads` API. The extension never reads, retains, or transmits
the recordings.

## Permissions

TabRec requests the minimum permissions required for tab recording:

- `tabCapture` — to capture the active tab's audio/video
- `downloads` — to save the recording locally
- `tabs` — to read the active tab's title for the filename
- `activeTab` — to scope capture to the tab the user explicitly chose
- `offscreen` — to host the MediaRecorder in a hidden document
- `storage` — to remember local toggle preferences (audio capture, countdown)
- `commands` — to register keyboard shortcuts

No host permissions are requested. TabRec cannot read or modify the
content of any web page.

If you turn on the optional Microphone toggle, Chrome asks for microphone
access once. The microphone audio is mixed into the local recording only;
it is never stored elsewhere or transmitted.

## Third parties

There are no third parties. TabRec does not use any analytics, ad,
crash-reporting, or tracking SDK.

## Contact

Questions: <YOUR EMAIL>
