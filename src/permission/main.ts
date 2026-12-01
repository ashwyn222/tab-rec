// Microphone permission page.
//
// The offscreen recorder cannot show Chrome's permission prompt and the popup
// closes as soon as the prompt takes focus, so the popup opens this page in a
// tab. Once granted, the permission belongs to the extension origin and the
// offscreen document can open the mic silently.

import type { PopupMessage } from "../recorder/types";

const status = document.getElementById("status") as HTMLParagraphElement;
const retry = document.getElementById("retry") as HTMLButtonElement;

function show(text: string, kind: "" | "ok" | "err" = ""): void {
  status.textContent = text;
  status.className = kind;
}

async function ask(): Promise<void> {
  retry.hidden = true;
  show("Waiting for Chrome's prompt…");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    const msg: PopupMessage = { type: "SET_PREFERENCES", includeMic: true };
    await chrome.runtime.sendMessage(msg);
    show("Microphone allowed. You can record now; this tab closes by itself.", "ok");
    setTimeout(() => {
      chrome.tabs.getCurrent((tab) => {
        if (tab?.id !== undefined) void chrome.tabs.remove(tab.id);
      });
    }, 1800);
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError") {
      show(
        "Microphone blocked. Click the icon at the right of the address bar (or the lock), allow the microphone, then ask again.",
        "err",
      );
    } else if (name === "NotFoundError") {
      show("No microphone found. Plug one in and ask again.", "err");
    } else {
      show(`Could not open the microphone: ${String(err)}`, "err");
    }
    retry.hidden = false;
  }
}

retry.addEventListener("click", () => void ask());
void ask();
