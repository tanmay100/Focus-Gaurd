export const TIMER_MODES = Object.freeze({
  IDLE: 'IDLE',
  FOCUS: 'FOCUS',
  SHORT_BREAK: 'SHORT_BREAK',
  LONG_BREAK: 'LONG_BREAK',
  PAUSED: 'PAUSED'
});

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'focusguard_settings',
  TIMER_STATE: 'focusguard_timer_state',
  SESSION_HISTORY: 'focusguard_session_history',
  STATS_HISTORY: 'focusguard_stats_history',
  TODOS: 'focusguard_todos'
});

export const DEFAULT_POMODORO_SETTINGS = Object.freeze({
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4
});

export const TIMER_ALARM_NAME = 'focusguard-pomodoro-timer';

