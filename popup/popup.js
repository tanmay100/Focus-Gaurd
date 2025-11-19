import {
  DEFAULT_POMODORO_SETTINGS,
  STORAGE_KEYS,
  TIMER_MODES
} from '../utils/constants.js';
import { getReadableLabel } from '../utils/timer.js';
import { getTodos, saveTodos } from '../utils/storage.js';

const countdownEl = document.getElementById('countdown');
const modeLabelEl = document.getElementById('mode-label');
const cycleLabelEl = document.getElementById('cycle-label');
const sessionCountEl = document.getElementById('session-count');
const phaseValueEl = document.getElementById('phase-value');
const alarmAudioEl = document.getElementById('alarm-audio');
const todoForm = document.getElementById('popup-todo-form');
const todoInput = document.getElementById('popup-todo-input');
const todoPriority = document.getElementById('popup-todo-priority');
const todoListEl = document.getElementById('popup-todo-list');
const todoCountEl = document.getElementById('popup-todo-count');

const startBtn = document.getElementById('start-btn');
const pauseBtn = document.getElementById('pause-btn');
const resumeBtn = document.getElementById('resume-btn');
const resetBtn = document.getElementById('reset-btn');
const settingsBtn = document.getElementById('open-settings');
const navBackBtn = document.getElementById('nav-back');
const screenTitleEl = document.getElementById('screen-title');
const featureButtons = document.querySelectorAll('.feature-card');

const screens = {
  home: document.getElementById('screen-home'),
  pomodoro: document.getElementById('screen-pomodoro'),
  music: document.getElementById('screen-music'),
  todo: document.getElementById('screen-todo')
};

const SCREEN_TITLES = {
  home: 'Features',
  pomodoro: 'Pomodoro Focus',
  music: 'Calm Music',
  todo: 'Smart To-Do'
};

const ALERT_COPY = {
  [TIMER_MODES.SHORT_BREAK]: 'Focus round complete. Enjoy a short break.',
  [TIMER_MODES.LONG_BREAK]: 'Deep focus complete. Take a long, restorative break.',
  [TIMER_MODES.FOCUS]: 'Break finished. Let’s get back to focus!',
  default: 'Timer phase updated.'
};

let currentState = null;
let settings = DEFAULT_POMODORO_SETTINGS;
let tickerId = null;
let activeScreen = 'home';
let todoItems = [];

init();

async function init() {
  switchScreen('home');
  await hydrateSettings();
  wireEventHandlers();
  wireTodoHandlers();
  await refreshState();
  await loadTodos();
  startTicker();

  chrome.runtime.onMessage.addListener((message) => {
    if (!message?.type) {
      return;
    }
    if (message.type === 'TIMER_STATE_UPDATED') {
      applyState(message.payload);
      return;
    }
    if (message.type === 'PHASE_ALERT') {
      handlePhaseAlert(message.payload);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[STORAGE_KEYS.SETTINGS]) {
      settings = {
        ...DEFAULT_POMODORO_SETTINGS,
        ...(changes[STORAGE_KEYS.SETTINGS].newValue || {})
      };
      if (currentState) {
        applyState(currentState);
      }
    }
    if (area === 'sync' && changes[STORAGE_KEYS.TODOS]) {
      loadTodos(true);
    }
  });
}

async function hydrateSettings() {
  const stored = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
  settings = {
    ...DEFAULT_POMODORO_SETTINGS,
    ...(stored[STORAGE_KEYS.SETTINGS] || {})
  };
}

function wireEventHandlers() {
  startBtn.addEventListener('click', () => sendCommand('START_POMODORO'));
  pauseBtn.addEventListener('click', () => sendCommand('PAUSE_TIMER'));
  resumeBtn.addEventListener('click', () => sendCommand('RESUME_TIMER'));
  resetBtn.addEventListener('click', () => sendCommand('RESET_TIMER'));
  settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
  navBackBtn.addEventListener('click', () => switchScreen('home'));
  featureButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const feature = btn.dataset.feature;
      if (feature && screens[feature]) {
        switchScreen(feature);
      }
    });
  });
}

function wireTodoHandlers() {
  if (todoForm) {
    todoForm.addEventListener('submit', handleTodoSubmit);
  }
  if (todoListEl) {
    todoListEl.addEventListener('change', handleTodoChange);
    todoListEl.addEventListener('click', handleTodoClick);
  }
}

async function refreshState() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_TIMER_STATE' });
  applyState(response.state);
}

function startTicker() {
  if (tickerId) {
    clearInterval(tickerId);
  }
  tickerId = setInterval(() => {
    if (currentState) {
      updateCountdown();
    }
  }, 500);
}

function applyState(state) {
  currentState = state;
  modeLabelEl.textContent = getReadableLabel(state.mode);
  phaseValueEl.textContent = getReadableLabel(state.mode);
  sessionCountEl.textContent = state.completedFocusSessions || 0;

  const cycleIndex =
    state.mode === TIMER_MODES.FOCUS
      ? Math.min(settings.cyclesBeforeLongBreak, (state.cycleProgress || 0) + 1)
      : Math.min(settings.cyclesBeforeLongBreak, state.cycleProgress || 0);
  cycleLabelEl.textContent = `Cycle ${cycleIndex} / ${settings.cyclesBeforeLongBreak}`;

  updateButtonStates();
  updateCountdown();
}

function updateCountdown() {
  if (!currentState) {
    return;
  }

  let remaining = currentState.remainingMs || 0;
  if (currentState.isRunning && currentState.endsAt) {
    remaining = Math.max(0, currentState.endsAt - Date.now());
  }

  countdownEl.textContent = formatDuration(remaining);
}

function updateButtonStates() {
  const isIdle = currentState.mode === TIMER_MODES.IDLE;
  startBtn.disabled = currentState.isRunning || (!isIdle && currentState.mode !== TIMER_MODES.PAUSED);
  pauseBtn.disabled = !currentState.isRunning;
  resumeBtn.disabled =
    currentState.isRunning || !currentState.remainingMs || currentState.remainingMs <= 0;
  resetBtn.disabled = currentState.mode === TIMER_MODES.IDLE && !currentState.isRunning;
}

async function sendCommand(type) {
  await chrome.runtime.sendMessage({ type });
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function switchScreen(screenId) {
  if (!screens[screenId]) {
    return;
  }

  Object.entries(screens).forEach(([id, element]) => {
    if (!element) {
      return;
    }
    element.classList.toggle('active', id === screenId);
  });

  if (screenId === 'home') {
    navBackBtn.classList.remove('visible');
  } else {
    navBackBtn.classList.add('visible');
  }

  screenTitleEl.textContent = SCREEN_TITLES[screenId] || 'FocusGuard';
  activeScreen = screenId;
}

function handlePhaseAlert(payload = {}) {
  const nextMode = payload?.nextMode;
  playAlarmSound(nextMode);
  alert(getAlertCopy(nextMode));
}

function getAlertCopy(nextMode) {
  return ALERT_COPY[nextMode] || ALERT_COPY.default;
}

function playAlarmSound() {
  if (!alarmAudioEl) {
    return;
  }
  alarmAudioEl.currentTime = 0;
  const playPromise = alarmAudioEl.play();
  if (playPromise?.catch) {
    playPromise.catch((error) => {
      console.debug('FocusGuard popup audio blocked', error);
    });
  }
}

window.addEventListener(
  'pointerdown',
  () => {
    if (alarmAudioEl) {
      alarmAudioEl.play().then(() => {
        alarmAudioEl.pause();
        alarmAudioEl.currentTime = 0;
      }).catch(() => {});
    }
  },
  { once: true }
);

async function loadTodos(silent = false) {
  todoItems = await getTodos();
  renderTodos();
  if (!silent && todoItems.length && activeScreen !== 'todo') {
    // future: show badge if needed
  }
}

async function handleTodoSubmit(event) {
  event.preventDefault();
  const title = todoInput.value.trim();
  const priority = todoPriority.value;
  if (!title) {
    return;
  }
  const newTodo = {
    id: generateId(),
    title,
    priority,
    completed: false,
    createdAt: Date.now()
  };
  todoItems = [newTodo, ...todoItems];
  await saveTodos(todoItems);
  renderTodos();
  todoForm.reset();
  todoInput.focus();
}

function renderTodos() {
  if (!todoListEl) {
    return;
  }
  if (!todoItems.length) {
    todoListEl.innerHTML = '<li class="muted">No tasks yet.</li>';
  } else {
    todoListEl.innerHTML = todoItems
      .map(
        (todo) => `
        <li class="todo-item priority-${todo.priority}">
          <div class="todo-main">
            <input type="checkbox" class="todo-checkbox" data-id="${todo.id}" ${
              todo.completed ? 'checked' : ''
            } />
            <span class="todo-title ${todo.completed ? 'completed' : ''}">${todo.title}</span>
            <span class="priority-pill priority-${todo.priority}">${todo.priority}</span>
          </div>
          <div class="todo-controls">
            <button class="icon-btn todo-edit" data-id="${todo.id}" title="Edit task">✏️</button>
            <button class="icon-btn todo-priority" data-id="${todo.id}" title="Change priority">🎯</button>
            <button class="icon-btn todo-delete" data-id="${todo.id}" title="Delete task">🗑️</button>
          </div>
        </li>
      `
      )
      .join('');
  }

  if (todoCountEl) {
    const count = todoItems.length;
    todoCountEl.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
  }
}

async function handleTodoChange(event) {
  const target = event.target;
  if (!target.classList.contains('todo-checkbox')) {
    return;
  }
  const id = target.dataset.id;
  todoItems = todoItems.map((todo) =>
    todo.id === id ? { ...todo, completed: target.checked } : todo
  );
  await saveTodos(todoItems);
  renderTodos();
}

async function handleTodoClick(event) {
  const target = event.target;
  if (target.classList.contains('todo-delete')) {
    const id = target.dataset.id;
    todoItems = todoItems.filter((todo) => todo.id !== id);
    await saveTodos(todoItems);
    renderTodos();
  } else if (target.classList.contains('todo-edit')) {
    const id = target.dataset.id;
    const current = todoItems.find((todo) => todo.id === id);
    if (!current) {
      return;
    }
    const updated = prompt('Update task', current.title)?.trim();
    if (!updated) {
      return;
    }
    todoItems = todoItems.map((todo) => (todo.id === id ? { ...todo, title: updated } : todo));
    await saveTodos(todoItems);
    renderTodos();
  } else if (target.classList.contains('todo-priority')) {
    const id = target.dataset.id;
    const current = todoItems.find((todo) => todo.id === id);
    if (!current) {
      return;
    }
    const levels = ['high', 'medium', 'low'];
    const next = levels[(levels.indexOf(current.priority) + 1) % levels.length];
    todoItems = todoItems.map((todo) =>
      todo.id === id ? { ...todo, priority: next } : todo
    );
    await saveTodos(todoItems);
    renderTodos();
  }
}

function generateId() {
  if (crypto?.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

