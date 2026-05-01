const STORAGE_KEYS = {
  blockedSites: "blockedSites",
  sessionActive: "sessionActive",
  timerEndTime: "timerEndTime",
  sessionDurationMinutes: "sessionDurationMinutes"
};

const SESSION_ALARM = "focusBlockerSessionEnd";
const DNR_RULE_ID_BASE = 1000;
const DEFAULT_FOCUS_DURATION_MINUTES = 25;
const MIN_FOCUS_DURATION_MINUTES = 1;
const MAX_FOCUS_DURATION_MINUTES = 480;
let cachedState = {
  blockedSites: [],
  sessionActive: false,
  timerEndTime: null,
  sessionDurationMinutes: DEFAULT_FOCUS_DURATION_MINUTES
};

async function getState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.blockedSites,
    STORAGE_KEYS.sessionActive,
    STORAGE_KEYS.timerEndTime,
    STORAGE_KEYS.sessionDurationMinutes
  ]);

  const storedDuration = Number(data[STORAGE_KEYS.sessionDurationMinutes]);
  const sessionDurationMinutes = Number.isInteger(storedDuration) && storedDuration >= MIN_FOCUS_DURATION_MINUTES
    ? storedDuration
    : DEFAULT_FOCUS_DURATION_MINUTES;

  return {
    blockedSites: Array.isArray(data[STORAGE_KEYS.blockedSites]) ? data[STORAGE_KEYS.blockedSites] : [],
    sessionActive: Boolean(data[STORAGE_KEYS.sessionActive]),
    timerEndTime: typeof data[STORAGE_KEYS.timerEndTime] === "number" ? data[STORAGE_KEYS.timerEndTime] : null,
    sessionDurationMinutes
  };
}

async function saveState(nextState) {
  cachedState = {
    blockedSites: Array.isArray(nextState.blockedSites) ? nextState.blockedSites : [],
    sessionActive: Boolean(nextState.sessionActive),
    timerEndTime: typeof nextState.timerEndTime === "number" ? nextState.timerEndTime : null,
    sessionDurationMinutes: Number.isInteger(nextState.sessionDurationMinutes)
      ? nextState.sessionDurationMinutes
      : DEFAULT_FOCUS_DURATION_MINUTES
  };

  await chrome.storage.local.set(cachedState);
}

function normalizeDurationMinutes(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  const duration = Math.floor(parsed);
  if (duration < MIN_FOCUS_DURATION_MINUTES || duration > MAX_FOCUS_DURATION_MINUTES) {
    return null;
  }

  return duration;
}

function normalizeDomain(value) {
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

async function scheduleSessionAlarm(endTime) {
  await chrome.alarms.clear(SESSION_ALARM);
  if (typeof endTime === "number" && endTime > Date.now()) {
    chrome.alarms.create(SESSION_ALARM, { when: endTime });
  }
}

function createRuleId(domain, index) {
  let hash = 0;

  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) % 100000;
  }

  return DNR_RULE_ID_BASE + hash + index;
}

async function syncDynamicRules(state) {
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingRules.map((rule) => rule.id);
  const addRules = [];

  if (state.sessionActive && state.blockedSites.length) {
    state.blockedSites.forEach((domain, index) => {
      addRules.push({
        id: createRuleId(domain, index),
        priority: 1,
        action: {
          type: "redirect",
          redirect: {
            extensionPath: "/blocked.html"
          }
        },
        condition: {
          urlFilter: `||${domain}^`,
          resourceTypes: ["main_frame"]
        }
      });
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

async function stopSession() {
  await saveState({
    ...cachedState,
    sessionActive: false,
    timerEndTime: null
  });
  await chrome.alarms.clear(SESSION_ALARM);
  await syncDynamicRules(cachedState);
}

async function startSession(durationMinutes) {
  const endTime = Date.now() + durationMinutes * 60 * 1000;
  await saveState({
    ...cachedState,
    sessionActive: true,
    timerEndTime: endTime,
    sessionDurationMinutes: durationMinutes
  });
  await scheduleSessionAlarm(endTime);
  await syncDynamicRules(cachedState);
  return endTime;
}

async function ensureValidSession() {
  const state = await getState();
  cachedState = state;

  if (!state.sessionActive || !state.timerEndTime) {
    await chrome.alarms.clear(SESSION_ALARM);
    await syncDynamicRules({ ...state, sessionActive: false });
    return state;
  }

  if (state.timerEndTime <= Date.now()) {
    await stopSession();
    return {
      ...state,
      sessionActive: false,
      timerEndTime: null
    };
  }

  await scheduleSessionAlarm(state.timerEndTime);
  await syncDynamicRules(state);
  return state;
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureValidSession();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureValidSession();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes[STORAGE_KEYS.blockedSites]) {
    cachedState.blockedSites = Array.isArray(changes[STORAGE_KEYS.blockedSites].newValue)
      ? changes[STORAGE_KEYS.blockedSites].newValue
      : [];
  }

  if (changes[STORAGE_KEYS.sessionActive]) {
    cachedState.sessionActive = Boolean(changes[STORAGE_KEYS.sessionActive].newValue);
  }

  if (changes[STORAGE_KEYS.timerEndTime]) {
    cachedState.timerEndTime = typeof changes[STORAGE_KEYS.timerEndTime].newValue === "number"
      ? changes[STORAGE_KEYS.timerEndTime].newValue
      : null;
  }

  if (changes[STORAGE_KEYS.sessionDurationMinutes]) {
    const nextDuration = Number(changes[STORAGE_KEYS.sessionDurationMinutes].newValue);
    cachedState.sessionDurationMinutes = Number.isInteger(nextDuration) && nextDuration >= MIN_FOCUS_DURATION_MINUTES
      ? nextDuration
      : DEFAULT_FOCUS_DURATION_MINUTES;
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== SESSION_ALARM) {
    return;
  }

  await stopSession();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    const state = await ensureValidSession();

    switch (message && message.type) {
      case "getState":
        sendResponse({ ok: true, state });
        return;
      case "addSite": {
        const domain = normalizeDomain(message.domain);
        if (!domain) {
          sendResponse({ ok: false, error: "Enter a valid domain like youtube.com." });
          return;
        }

        if (state.blockedSites.includes(domain)) {
          sendResponse({ ok: false, error: "That site is already in the blocked list." });
          return;
        }

        const blockedSites = [...state.blockedSites, domain].sort();
        const nextState = { ...state, blockedSites };
        await saveState(nextState);
        // Ensure dynamic declarativeNetRequest rules are updated immediately so
        // newly added domains are blocked during an active session.
        await syncDynamicRules(cachedState);
        sendResponse({ ok: true, state: cachedState });
        return;
      }
      case "updateDuration": {
        const nextDuration = normalizeDurationMinutes(message.durationMinutes);

        if (nextDuration === null) {
          sendResponse({ ok: false, error: `Enter a session length between ${MIN_FOCUS_DURATION_MINUTES} and ${MAX_FOCUS_DURATION_MINUTES} minutes.` });
          return;
        }

        await saveState({ ...state, sessionDurationMinutes: nextDuration });
        sendResponse({ ok: true, state: cachedState });
        return;
      }
      case "removeSite": {
        const blockedSites = state.blockedSites.filter((site) => site !== message.domain);
        const nextState = { ...state, blockedSites };
        await saveState(nextState);
        await syncDynamicRules(nextState);
        sendResponse({ ok: true, state: cachedState });
        return;
      }
      case "startSession": {
        const requestedDuration = normalizeDurationMinutes(message.durationMinutes);

        if (requestedDuration === null) {
          sendResponse({ ok: false, error: `Enter a session length between ${MIN_FOCUS_DURATION_MINUTES} and ${MAX_FOCUS_DURATION_MINUTES} minutes.` });
          return;
        }

        const endTime = await startSession(requestedDuration);
        sendResponse({ ok: true, state: { ...cachedState, timerEndTime: endTime } });
        return;
      }
      case "stopSession":
        await stopSession();
        sendResponse({ ok: true, state: cachedState });
        return;
      case "openOriginalUrl": {
        const url = message.url;
        // Open the provided URL or fallback to the first blocked domain.
        if (url && typeof url === "string") {
          try {
            const tab = await chrome.tabs.create({ url });
            sendResponse({ ok: true, tabId: (tab && tab.id) });
          } catch (e) {
            sendResponse({ ok: false, error: String(e) });
          }

          return;
        }

        const fallbackDomain = Array.isArray(cachedState.blockedSites) && cachedState.blockedSites.length
          ? cachedState.blockedSites[0]
          : null;

        if (fallbackDomain) {
          const fallbackUrl = `https://${fallbackDomain}`;
          try {
            const tab = await chrome.tabs.create({ url: fallbackUrl });
            sendResponse({ ok: true, fallback: true, url: fallbackUrl, tabId: (tab && tab.id) });
          } catch (e) {
            sendResponse({ ok: false, error: String(e) });
          }
          return;
        }

        sendResponse({ ok: false, error: "No URL provided and no blocked sites available." });
        return;
      }
      default:
        sendResponse({ ok: false, error: "Unknown action." });
    }
  })();

  return true;
});
