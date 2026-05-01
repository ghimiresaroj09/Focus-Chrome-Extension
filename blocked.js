const blockedTimerEl = document.getElementById("blockedTimer");

function formatTime(millisecondsRemaining) {
  const totalSeconds = Math.max(0, Math.ceil(millisecondsRemaining / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

async function updateBlockedTimer() {
  try {
    const data = await chrome.storage.local.get(["sessionActive", "timerEndTime"]);
    const sessionActive = Boolean(data.sessionActive);
    const timerEndTime = typeof data.timerEndTime === "number" ? data.timerEndTime : null;

    // Determine the original URL the user attempted to open. Prefer explicit `target` query
    // param (if present), otherwise fall back to document.referrer which should contain
    // the original page URL when redirected via declarativeNetRequest.
    const urlParams = new URLSearchParams(window.location.search);
    const targetFromQuery = urlParams.get("target");
    const originalUrl = targetFromQuery || document.referrer || null;


    if (!sessionActive || !timerEndTime) {
      blockedTimerEl.textContent = "00:00";
      // If session ended and we have an original URL, ask background to open it in a new tab,
      // then close this blocked page.
      if (!window.__focusBlockerRedirected) {
        window.__focusBlockerRedirected = true;
        try {
          chrome.runtime.sendMessage({ type: "openOriginalUrl", url: originalUrl || null }, () => {
            try { window.close(); } catch (e) { /* ignore */ }
          });
        } catch (e) {
          // swallow in production
        }
      }
      return;
    }

    const remaining = timerEndTime - Date.now();
    if (remaining <= 0) {
      blockedTimerEl.textContent = "00:00";
      if (!window.__focusBlockerRedirected) {
        window.__focusBlockerRedirected = true;
        try {
          chrome.runtime.sendMessage({ type: "openOriginalUrl", url: originalUrl || null }, () => {
            try { window.close(); } catch (e) { /* ignore */ }
          });
        } catch (e) {
          // swallow in production
        }
      }
      return;
    }

    blockedTimerEl.textContent = formatTime(remaining);
  } catch (error) {
    console.error("Error fetching timer state:", error);
  }
}

setInterval(updateBlockedTimer, 1000);
updateBlockedTimer();
