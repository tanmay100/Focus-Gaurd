import { DEFAULT_POMODORO_SETTINGS, STORAGE_KEYS, TIMER_MODES } from './constants.js';

const defaultTimerState = {
  mode: TIMER_MODES.IDLE,
  isRunning: false,
  startedAt: null,
  endsAt: null,
  remainingMs: DEFAULT_POMODORO_SETTINGS.focusMinutes * 60 * 1000,
  completedFocusSessions: 0,
  completedCycles: 0,
  cycleProgress: 0
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
  return {
    ...DEFAULT_POMODORO_SETTINGS,
    ...(stored[STORAGE_KEYS.SETTINGS] || {})
  };
}

export async function saveSettings(settings) {
  const payload = {
    ...DEFAULT_POMODORO_SETTINGS,
    ...settings
  };
  await chrome.storage.sync.set({
    [STORAGE_KEYS.SETTINGS]: payload
  });
  return payload;
}

export async function getTimerState() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.TIMER_STATE);
  return {
    ...defaultTimerState,
    ...(stored[STORAGE_KEYS.TIMER_STATE] || {})
  };
}

export async function saveTimerState(stateUpdates) {
  const current = await getTimerState();
  const nextState = {
    ...current,
    ...stateUpdates
  };
  await chrome.storage.local.set({
    [STORAGE_KEYS.TIMER_STATE]: nextState
  });
  return nextState;
}

export async function resetTimerState(overrides = {}) {
  const nextState = {
    ...defaultTimerState,
    ...overrides
  };
  await chrome.storage.local.set({
    [STORAGE_KEYS.TIMER_STATE]: nextState
  });
  return nextState;
}

const defaultStatsEntry = () => ({
  focusMinutes: 0,
  breakMinutes: 0,
  sessionsCompleted: 0,
  distractionAttempts: 0,
  distractionSites: {},
  lastUpdated: Date.now()
});

export async function getStatsHistory() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.STATS_HISTORY);
  return stored[STORAGE_KEYS.STATS_HISTORY] || {};
}

export async function recordPhaseStats(mode, durationMs) {
  if (
    mode !== TIMER_MODES.FOCUS &&
    mode !== TIMER_MODES.SHORT_BREAK &&
    mode !== TIMER_MODES.LONG_BREAK
  ) {
    return;
  }

  const minutes = Math.max(1, Math.round(Math.max(0, durationMs) / 60000));
  const dateKey = getDateKey();
  const history = await getStatsHistory();
  const entry = history[dateKey] ? { ...history[dateKey] } : defaultStatsEntry();

  if (mode === TIMER_MODES.FOCUS) {
    entry.focusMinutes += minutes;
    entry.sessionsCompleted += 1;
  } else {
    entry.breakMinutes += minutes;
  }

  entry.lastUpdated = Date.now();
  history[dateKey] = entry;
  await chrome.storage.local.set({
    [STORAGE_KEYS.STATS_HISTORY]: history
  });
}

export async function recordDistractionAttempt(url) {
  const dateKey = getDateKey();
  const history = await getStatsHistory();
  const entry = history[dateKey] ? { ...history[dateKey] } : defaultStatsEntry();
  const hostname = extractHostname(url);

  entry.distractionAttempts += 1;
  entry.distractionSites = {
    ...entry.distractionSites,
    [hostname]: (entry.distractionSites?.[hostname] || 0) + 1
  };
  entry.lastUpdated = Date.now();
  history[dateKey] = entry;

  await chrome.storage.local.set({
    [STORAGE_KEYS.STATS_HISTORY]: history
  });
}

export async function getTodos() {
  const stored = await chrome.storage.sync.get(STORAGE_KEYS.TODOS);
  const todos = stored[STORAGE_KEYS.TODOS];
  return Array.isArray(todos) ? todos : [];
}

export async function saveTodos(todos) {
  await chrome.storage.sync.set({
    [STORAGE_KEYS.TODOS]: todos
  });
  return todos;
}

function getDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function extractHostname(url) {
  try {
    const { hostname } = new URL(url);
    return hostname.replace(/^www\./i, '');
  } catch (error) {
    return 'unknown';
  }
}

