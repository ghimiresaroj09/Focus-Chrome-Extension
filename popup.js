const timerEl = document.getElementById("timer");
const sessionStatusEl = document.getElementById("sessionStatus");
const blockedListEl = document.getElementById("blockedList");
const blockedCountEl = document.getElementById("blockedCount");
const durationValueEl = document.getElementById("durationValue");
const durationDecrementBtn = document.getElementById("durationDecrement");
const durationIncrementBtn = document.getElementById("durationIncrement");
const durationDecrementLargeBtn = document.getElementById("durationDecrementLarge");
const durationIncrementLargeBtn = document.getElementById("durationIncrementLarge");
const siteInputEl = document.getElementById("siteInput");
const addSiteButton = document.getElementById("addSiteButton");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const messageEl = document.getElementById("message");

let currentState = {
  blockedSites: [],
  sessionActive: false,
  timerEndTime: null,
  sessionDurationMinutes: 25
};
let countdownIntervalId = null;

function formatTime(millisecondsRemaining) {
  const totalSeconds = Math.max(0, Math.ceil(millisecondsRemaining / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function normalizeDomainInput(value) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  const candidate = trimmed.includes("//") ? trimmed : `https://${trimmed}`;

  try {
    const url = new URL(candidate);
    const hostname = url.hostname.replace(/^www\./, "");

    if (!hostname || !hostname.includes(".")) {
      return null;
    }

    if (!/^[a-z0-9.-]+$/.test(hostname)) {
      return null;
    }

    return hostname;
  } catch {
    return null;
  }
}

function setMessage(text, isError = true) {
  messageEl.textContent = text;
  messageEl.classList.toggle("error", isError);
  messageEl.classList.toggle("success", !isError);
}

function clearMessage() {
  messageEl.textContent = "";
  messageEl.classList.remove("error", "success");
}

function renderBlockedList() {
  blockedListEl.innerHTML = "";
  blockedCountEl.textContent = String(currentState.blockedSites.length);

  if (!currentState.blockedSites.length) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "empty-state";
    emptyItem.textContent = "No blocked sites yet.";
    blockedListEl.appendChild(emptyItem);
    return;
  }

  for (const site of currentState.blockedSites) {
    const item = document.createElement("li");
    item.className = "blocked-item";

    const label = document.createElement("span");
    label.textContent = site;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.textContent = "Remove";
    removeButton.addEventListener("click", async () => {
      const response = await sendMessage({ type: "removeSite", domain: site });
      if (response.ok) {
        updateUI(response.state);
        setMessage(`Removed ${site}.`, false);
      } else {
        setMessage(response.error || "Could not remove site.");
      }
    });

    item.append(label, removeButton);
    blockedListEl.appendChild(item);
  }
}

function renderTimer() {
  if (!currentState.sessionActive || !currentState.timerEndTime) {
    const inactiveMinutes = Number.isInteger(currentState.sessionDurationMinutes)
      ? currentState.sessionDurationMinutes
      : 25;
    timerEl.textContent = formatTime(inactiveMinutes * 60 * 1000);
    sessionStatusEl.textContent = "Session inactive";
    sessionStatusEl.classList.remove("active");
    startButton.disabled = false;
    stopButton.disabled = true;
    durationDecrementBtn.disabled = false;
    durationIncrementBtn.disabled = false;
    durationDecrementLargeBtn.disabled = false;
    durationIncrementLargeBtn.disabled = false;
    return;
  }

  const remaining = currentState.timerEndTime - Date.now();
  timerEl.textContent = formatTime(remaining);
  sessionStatusEl.textContent = "Session active";
  sessionStatusEl.classList.add("active");
  startButton.disabled = true;
  stopButton.disabled = false;
  durationDecrementBtn.disabled = true;
  durationIncrementBtn.disabled = true;
  durationDecrementLargeBtn.disabled = true;
  durationIncrementLargeBtn.disabled = true;

  if (remaining <= 0) {
    refreshState();
  }
}

function updateUI(state) {
  currentState = state;
  durationValueEl.textContent = String(currentState.sessionDurationMinutes || 25);
  renderBlockedList();
  renderTimer();
}

function sendMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }

      resolve(response || { ok: false, error: "No response from background." });
    });
  });
}

async function refreshState() {
  const response = await sendMessage({ type: "getState" });
  if (response.ok) {
    updateUI(response.state);
  }
}

async function handleAddSite() {
  clearMessage();
  const domain = normalizeDomainInput(siteInputEl.value);

  if (!siteInputEl.value.trim()) {
    setMessage("Enter a website domain first.");
    return;
  }

  if (!domain) {
    setMessage("Enter a valid domain like youtube.com.");
    return;
  }

  const response = await sendMessage({ type: "addSite", domain });
  if (response.ok) {
    siteInputEl.value = "";
    updateUI(response.state);
    setMessage(`Added ${domain}.`, false);
  } else {
    setMessage(response.error || "Could not add site.");
  }
}

async function handleStartSession() {
  clearMessage();
  const durationMinutes = currentState.sessionDurationMinutes;

  const response = await sendMessage({ type: "startSession", durationMinutes });
  if (response.ok) {
    updateUI(response.state);
    setMessage(`Focus session started for ${durationMinutes} minute${durationMinutes === 1 ? "" : "s"}.`, false);
  } else {
    setMessage(response.error || "Could not start session.");
  }
}

async function handleStopSession() {
  clearMessage();
  const response = await sendMessage({ type: "stopSession" });
  if (response.ok) {
    updateUI(response.state);
    setMessage("Focus session stopped.", false);
  } else {
    setMessage(response.error || "Could not stop session.");
  }
}

function startCountdown() {
  if (countdownIntervalId) {
    clearInterval(countdownIntervalId);
  }

  countdownIntervalId = setInterval(renderTimer, 1000);
}

async function handleDurationChange(delta) {
  const nextDuration = currentState.sessionDurationMinutes + delta;
  if (nextDuration >= 1 && nextDuration <= 480) {
    currentState.sessionDurationMinutes = nextDuration;
    durationValueEl.textContent = String(nextDuration);
    await sendMessage({ type: "updateDuration", durationMinutes: nextDuration });
  }
}

addSiteButton.addEventListener("click", handleAddSite);
startButton.addEventListener("click", handleStartSession);
stopButton.addEventListener("click", handleStopSession);
durationDecrementBtn.addEventListener("click", () => handleDurationChange(-1));
durationIncrementBtn.addEventListener("click", () => handleDurationChange(1));
durationDecrementLargeBtn.addEventListener("click", () => handleDurationChange(-10));
durationIncrementLargeBtn.addEventListener("click", () => handleDurationChange(10));
siteInputEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    handleAddSite();
  }
});

(async function init() {
  await refreshState();
  startCountdown();
})();
