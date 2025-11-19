import { DEFAULT_POMODORO_SETTINGS, STORAGE_KEYS, TIMER_ALARM_NAME, TIMER_MODES } from '../utils/constants.js';
import {
  getSettings,
  getTimerState,
  recordPhaseStats,
  resetTimerState,
  saveTimerState
} from '../utils/storage.js';
import { getCycleTransition, getDurationMs } from '../utils/timer.js';

const OFFSCREEN_DOCUMENT_PATH = 'offscreen/alert.html';

chrome.runtime.onInstalled.addListener(async () => {
  await ensureInitialState();
});

chrome.runtime.onStartup.addListener(async () => {
  await restoreRunningTimer();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === TIMER_ALARM_NAME) {
    await handleTimerCompletion();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const { type, payload } = message || {};
  if (!type) {
    return false;
  }

  (async () => {
    try {
      let state;
      switch (type) {
        case 'GET_TIMER_STATE':
          state = await getTimerState();
          break;
        case 'START_POMODORO':
          state = await startPomodoro();
          break;
        case 'PAUSE_TIMER':
          state = await pauseTimer();
          break;
        case 'RESUME_TIMER':
          state = await resumeTimer();
          break;
        case 'RESET_TIMER':
          state = await resetPomodoro();
          break;
        default:
          state = await getTimerState();
      }
      sendResponse({ state });
    } catch (error) {
      console.error('FocusGuard message error', error);
      sendResponse({ error: error.message });
    }
  })();

  return true;
});

async function ensureInitialState() {
  await ensureSettings();
  await ensureOffscreenDocument();
  const state = await getTimerState();
  if (!state.startedAt) {
    await resetTimerState();
  }
  await updateBadge(await getTimerState());
}

async function ensureSettings() {
  const current = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
  if (!current[STORAGE_KEYS.SETTINGS]) {
    await chrome.storage.sync.set({
      [STORAGE_KEYS.SETTINGS]: DEFAULT_POMODORO_SETTINGS
    });
  }
}

async function restoreRunningTimer() {
  const state = await getTimerState();
  if (!state.isRunning || !state.endsAt) {
    await ensureOffscreenDocument();
    await updateBadge(state);
    return;
  }

  const remaining = state.endsAt - Date.now();
  if (remaining <= 0) {
    await handleTimerCompletion();
    return;
  }

  await scheduleAlarm(state.endsAt);
  await updateBadge(state);
}

async function startPomodoro() {
  const settings = await getSettings();
  const duration = getDurationMs(TIMER_MODES.FOCUS, settings);
  const startedAt = Date.now();
  const endsAt = startedAt + duration;

  const state = await saveTimerState({
    mode: TIMER_MODES.FOCUS,
    isRunning: true,
    startedAt,
    endsAt,
    remainingMs: duration,
    cycleProgress: 0,
    completedCycles: 0
  });

  await scheduleAlarm(endsAt);
  await broadcastState(state);
  await updateBadge(state);
  return state;
}

async function pauseTimer() {
  const state = await getTimerState();
  if (!state.isRunning) {
    return state;
  }

  await chrome.alarms.clear(TIMER_ALARM_NAME);
  const remainingMs = Math.max(0, state.endsAt - Date.now());
  const updated = await saveTimerState({
    isRunning: false,
    remainingMs,
    mode: state.mode,
    startedAt: null,
    endsAt: null
  });

  await broadcastState(updated);
  await updateBadge(updated);
  return updated;
}

async function resumeTimer() {
  const state = await getTimerState();
  if (state.isRunning || !state.remainingMs || state.remainingMs <= 0) {
    return state;
  }

  const startedAt = Date.now();
  const endsAt = startedAt + state.remainingMs;
  const updated = await saveTimerState({
    isRunning: true,
    startedAt,
    endsAt
  });

  await scheduleAlarm(endsAt);
  await broadcastState(updated);
  await updateBadge(updated);
  return updated;
}

async function resetPomodoro() {
  await chrome.alarms.clear(TIMER_ALARM_NAME);
  const state = await resetTimerState();
  await broadcastState(state);
  await updateBadge(state);
  return state;
}

async function handleTimerCompletion() {
  const state = await getTimerState();
  const settings = await getSettings();

  let completedFocusSessions = state.completedFocusSessions || 0;
  let completedCycles = state.completedCycles || 0;
  let cycleProgress = state.cycleProgress || 0;

  if (state.mode === TIMER_MODES.FOCUS) {
    completedFocusSessions += 1;
  }

  if (state.mode === TIMER_MODES.LONG_BREAK) {
    completedCycles += 1;
  }

  const { nextMode, nextCycleProgress } = getCycleTransition(
    state.mode,
    cycleProgress,
    settings
  );

  cycleProgress = nextCycleProgress;

  await recordPhaseDuration(state, settings);

  const duration = getDurationMs(nextMode, settings);
  const startedAt = Date.now();
  const endsAt = startedAt + duration;

  const updated = await saveTimerState({
    mode: nextMode,
    isRunning: true,
    startedAt,
    endsAt,
    remainingMs: duration,
    completedFocusSessions,
    completedCycles,
    cycleProgress
  });

  await scheduleAlarm(endsAt);
  await triggerPhaseAlert(state.mode, nextMode);
  await broadcastState(updated);
  await updateBadge(updated);
  return updated;
}

async function recordPhaseDuration(state, settings) {
  if (!state?.mode) {
    return;
  }
  const trackableModes = [
    TIMER_MODES.FOCUS,
    TIMER_MODES.SHORT_BREAK,
    TIMER_MODES.LONG_BREAK
  ];
  if (!trackableModes.includes(state.mode)) {
    return;
  }
  const computedDuration =
    state.startedAt && state.endsAt
      ? state.endsAt - state.startedAt
      : getDurationMs(state.mode, settings);
  await recordPhaseStats(state.mode, computedDuration);
}

function notifyPhaseChange(previousMode, nextMode) {
  const title =
    nextMode === TIMER_MODES.FOCUS
      ? 'Time to focus'
      : nextMode === TIMER_MODES.LONG_BREAK
        ? 'Long break time'
        : 'Break time';
  const message =
    nextMode === TIMER_MODES.FOCUS
      ? 'Jump back into a focused session.'
      : 'You earned a break—step away for a moment.';
  const iconUrl = chrome.runtime.getURL('assets/icons/icon128.png');

  return chrome.notifications.create({
    type: 'basic',
    iconUrl,
    title,
    message: `Switched from ${previousMode} to ${nextMode}. ${message}`,
    requireInteraction: true,
    silent: false
  });
}

async function triggerPhaseAlert(previousMode, nextMode) {
  await notifyPhaseChange(previousMode, nextMode);
  await playAlarmTone(nextMode);
  broadcastPhaseAlert(previousMode, nextMode);
}

async function scheduleAlarm(whenTimestamp) {
  await chrome.alarms.clear(TIMER_ALARM_NAME);
  await chrome.alarms.create(TIMER_ALARM_NAME, { when: whenTimestamp });
}

function broadcastState(state) {
  try {
    chrome.runtime.sendMessage({
      type: 'TIMER_STATE_UPDATED',
      payload: state
    });
  } catch (error) {
    // No open listeners; safe to ignore.
    console.debug('FocusGuard: no listeners for timer update', error);
  }
}

function broadcastPhaseAlert(previousMode, nextMode) {
  try {
    chrome.runtime.sendMessage({
      type: 'PHASE_ALERT',
      payload: { previousMode, nextMode }
    });
  } catch (error) {
    console.debug('FocusGuard: no listeners for phase alert', error);
  }
}

async function playAlarmTone(nextMode) {
  if (!chrome.offscreen?.createDocument) {
    return;
  }
  await ensureOffscreenDocument();
  try {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_PLAY_TONE',
      payload: { nextMode }
    });
  } catch (error) {
    console.debug('FocusGuard: unable to trigger offscreen tone', error);
  }
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen?.createDocument) {
    return;
  }

  if (chrome.offscreen.hasDocument) {
    const hasDoc = await chrome.offscreen.hasDocument();
    if (hasDoc) {
      return;
    }
  }

  await chrome.offscreen.createDocument({
    url: chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH),
    reasons: ['AUDIO_PLAYBACK'],
    justification: 'Play audible alerts when FocusGuard phases change.'
  });
}

async function updateBadge(state) {
  let text = '';
  let color = '#5C6B73';

  if (state.isRunning && state.endsAt) {
    const remaining = Math.max(0, state.endsAt - Date.now());
    const minutes = Math.max(0, Math.ceil(remaining / 60000));
    text = minutes > 99 ? '99+' : String(minutes);
  } else if (state.mode === TIMER_MODES.PAUSED) {
    text = 'P';
  } else {
    text = '';
  }

  if (state.mode === TIMER_MODES.FOCUS) {
    color = '#E63946';
  } else if (state.mode === TIMER_MODES.SHORT_BREAK) {
    color = '#2A9D8F';
  } else if (state.mode === TIMER_MODES.LONG_BREAK) {
    color = '#264653';
  } else if (!state.isRunning && state.mode !== TIMER_MODES.IDLE) {
    color = '#F4A261';
  }

  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
}

