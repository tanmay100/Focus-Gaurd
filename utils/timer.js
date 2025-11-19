import { TIMER_MODES } from './constants.js';

export function getDurationMs(mode, settings) {
  switch (mode) {
    case TIMER_MODES.FOCUS:
      return settings.focusMinutes * 60 * 1000;
    case TIMER_MODES.SHORT_BREAK:
      return settings.shortBreakMinutes * 60 * 1000;
    case TIMER_MODES.LONG_BREAK:
      return settings.longBreakMinutes * 60 * 1000;
    default:
      return settings.focusMinutes * 60 * 1000;
  }
}

export function getCycleTransition(currentMode, cycleProgress, settings) {
  if (currentMode === TIMER_MODES.FOCUS) {
    const nextProgress = cycleProgress + 1;
    const shouldLongBreak = nextProgress >= settings.cyclesBeforeLongBreak;
    return {
      nextMode: shouldLongBreak ? TIMER_MODES.LONG_BREAK : TIMER_MODES.SHORT_BREAK,
      nextCycleProgress: shouldLongBreak ? 0 : nextProgress
    };
  }

  if (
    currentMode === TIMER_MODES.SHORT_BREAK ||
    currentMode === TIMER_MODES.LONG_BREAK ||
    currentMode === TIMER_MODES.IDLE ||
    currentMode === TIMER_MODES.PAUSED
  ) {
    return {
      nextMode: TIMER_MODES.FOCUS,
      nextCycleProgress: cycleProgress
    };
  }

  return {
    nextMode: TIMER_MODES.FOCUS,
    nextCycleProgress: cycleProgress
  };
}

export function isFocusMode(mode) {
  return mode === TIMER_MODES.FOCUS;
}

export function isBreakMode(mode) {
  return mode === TIMER_MODES.SHORT_BREAK || mode === TIMER_MODES.LONG_BREAK;
}

export function getReadableLabel(mode) {
  switch (mode) {
    case TIMER_MODES.FOCUS:
      return 'Focus';
    case TIMER_MODES.SHORT_BREAK:
      return 'Short Break';
    case TIMER_MODES.LONG_BREAK:
      return 'Long Break';
    case TIMER_MODES.PAUSED:
      return 'Paused';
    case TIMER_MODES.IDLE:
    default:
      return 'Idle';
  }
}

