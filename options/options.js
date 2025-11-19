import { DEFAULT_POMODORO_SETTINGS, STORAGE_KEYS } from '../utils/constants.js';
import { getSettings, getStatsHistory, getTodos, saveSettings, saveTodos } from '../utils/storage.js';

const form = document.getElementById('timer-form');
const statusMessage = document.getElementById('status-message');
const weeklyGraphEl = document.getElementById('weekly-graph');
const weekRangeLabelEl = document.getElementById('week-range-label');
const dailyListEl = document.getElementById('daily-list');
const todoToggleBtn = document.getElementById('todo-toggle');
const todoPanel = document.getElementById('todo-panel');
const todoForm = document.getElementById('todo-form');
const todoInput = document.getElementById('todo-input');
const todoPriority = document.getElementById('todo-priority');
const todoListEl = document.getElementById('todo-list');
const todoCountEl = document.getElementById('todo-count');
const todoCompletedEl = document.getElementById('todo-completed');
const todoPendingEl = document.getElementById('todo-pending');
const todoPriorityBreakdownEl = document.getElementById('todo-priority-breakdown');

let todos = [];

init();

async function init() {
  const settings = await getSettings();
  populateForm(settings);
  form.addEventListener('submit', handleSubmit);
  await renderWeeklySummary();
  await loadTodos();
  wireTodoHandlers();

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes[STORAGE_KEYS.STATS_HISTORY]) {
      await renderWeeklySummary();
    }
    if (area === 'sync' && changes[STORAGE_KEYS.TODOS]) {
      await loadTodos();
    }
  });
}

function populateForm(settings) {
  const merged = {
    ...DEFAULT_POMODORO_SETTINGS,
    ...settings
  };
  Object.entries(merged).forEach(([key, value]) => {
    const input = form.elements.namedItem(key);
    if (input) {
      input.value = value;
    }
  });
}

async function handleSubmit(event) {
  event.preventDefault();
  const formData = new FormData(form);
  const payload = {};

  for (const [key, value] of formData.entries()) {
    const numericValue = Number(value);
    if (Number.isNaN(numericValue) || numericValue <= 0) {
      showStatus('Please enter only positive values.', true);
      return;
    }
    payload[key] = numericValue;
  }

  await saveSettings(payload);
  showStatus('Durations saved successfully.');
}

function showStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.style.color = isError ? '#e63946' : 'var(--fg-text-muted)';
  if (!isError) {
    setTimeout(() => {
      statusMessage.textContent = '';
    }, 2500);
  }
}

async function renderWeeklySummary() {
  if (!weeklyGraphEl || !dailyListEl) {
    return;
  }

  const statsHistory = await getStatsHistory();
  const { days, startLabel, endLabel } = getWeekRange();
  const orderedData = days.map((day) => ({
    label: day.label,
    key: day.key,
    entry: statsHistory[day.key] || null
  }));

  renderWeeklyGraph(orderedData);
  renderDailyList(statsHistory);

  if (weekRangeLabelEl) {
    weekRangeLabelEl.textContent = `${startLabel} → ${endLabel}`;
  }
}

function getWeekRange() {
  const today = new Date();
  const dayOfWeek = today.getDay(); // 0 (Sun) - 6 (Sat)
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((dayOfWeek + 6) % 7));

  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    days.push({
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString(undefined, { weekday: 'short' })
    });
  }

  return {
    startLabel: formatDateLabel(monday.toISOString().slice(0, 10)),
    endLabel: formatDateLabel(days[6].key),
    days
  };
}

function renderDailyList(history) {
  if (!dailyListEl) {
    return;
  }
  const entries = Object.entries(history || {})
    .map(([key, entry]) => ({ key, entry }))
    .sort((a, b) => b.key.localeCompare(a.key))
    .slice(0, 7);

  if (!entries.length) {
    dailyListEl.innerHTML = '<p class="muted">No history yet.</p>';
    return;
  }

  dailyListEl.innerHTML = entries
    .map(({ key, entry }) => {
      const focusDisplay = formatMinutes(entry.focusMinutes || 0);
      const breakDisplay = formatMinutes(entry.breakMinutes || 0);
      const sessions = entry.sessionsCompleted || 0;
      return `
        <article class="daily-card">
          <div class="daily-info">
            <h3>${formatDateLabel(key)}</h3>
            <p>${sessions} session${sessions === 1 ? '' : 's'}</p>
          </div>
          <div class="daily-metrics">
            <div>
              <span>Focus</span>
              <strong>${focusDisplay}</strong>
            </div>
            <div>
              <span>Break</span>
              <strong>${breakDisplay}</strong>
            </div>
            <div>
              <span>Attempts</span>
              <strong>${entry.distractionAttempts || 0}</strong>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function formatMinutes(minutes) {
  if (minutes >= 60) {
    return `${(minutes / 60).toFixed(1)}h`;
  }
  return `${minutes}m`;
}

function formatDateLabel(key) {
  const date = new Date(key);
  if (Number.isNaN(date.getTime())) {
    return key;
  }
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

function renderWeeklyGraph(data) {
  if (!weeklyGraphEl) {
    return;
  }

  const maxMinutes = Math.max(
    1,
    ...data.map(({ entry }) => (entry ? entry.focusMinutes || 0 : 0))
  );
  const hasData = data.some(({ entry }) => entry && entry.focusMinutes > 0);

  if (!hasData) {
    weeklyGraphEl.innerHTML =
      '<p class="muted">No focus data yet. Complete a session to see insights.</p>';
    return;
  }

  weeklyGraphEl.innerHTML = `
    <div class="graph-bars">
      ${data
        .map(({ label, entry }) => {
          const minutes = entry ? entry.focusMinutes || 0 : 0;
          const height = Math.max(8, Math.round((minutes / maxMinutes) * 100));
          return `
            <div class="graph-bar">
              <div class="bar-value">${formatMinutes(minutes)}</div>
              <div class="bar" style="height:${height}%"></div>
              <p class="bar-label">${label}</p>
            </div>
          `;
        })
        .join('')}
    </div>
    <p class="muted">Each bar shows focus minutes logged that day.</p>
  `;
}

async function loadTodos() {
  todos = await getTodos();
  renderTodos();
}

function wireTodoHandlers() {
  if (todoToggleBtn && todoPanel) {
    todoToggleBtn.addEventListener('click', () => {
      todoPanel.classList.toggle('open');
    });
  }

  if (todoForm) {
    todoForm.addEventListener('submit', handleTodoSubmit);
  }

  if (todoListEl) {
    todoListEl.addEventListener('change', handleTodoChange);
    todoListEl.addEventListener('click', handleTodoClick);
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
  todos = [newTodo, ...todos];
  await saveTodos(todos);
  renderTodos(true);
  todoForm.reset();
  todoInput.focus();
}

function renderTodos(skipAutoOpen = false) {
  if (!todoListEl) {
    return;
  }

  if (!todos.length) {
    todoListEl.innerHTML = '<li class="muted">No tasks yet.</li>';
  } else {
    todoListEl.innerHTML = todos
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
            <select class="priority-select" data-id="${todo.id}">
              ${['high', 'medium', 'low']
                .map(
                  (level) =>
                    `<option value="${level}" ${todo.priority === level ? 'selected' : ''}>${capitalize(
                      level
                    )}</option>`
                )
                .join('')}
            </select>
            <button class="icon-btn todo-edit" data-id="${todo.id}" title="Edit task">✏️</button>
            <button class="icon-btn todo-delete" data-id="${todo.id}" title="Delete task">🗑️</button>
          </div>
        </li>
      `
      )
      .join('');
  }

  if (todoCountEl) {
    const count = todos.length;
    todoCountEl.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
  }

  const completed = todos.filter((todo) => todo.completed).length;
  const pending = todos.length - completed;
  if (todoCompletedEl) {
    todoCompletedEl.textContent = completed;
  }
  if (todoPendingEl) {
    todoPendingEl.textContent = pending;
  }
  if (todoPriorityBreakdownEl) {
    const priorityCounts = todos
      .filter((todo) => todo.completed)
      .reduce(
        (acc, todo) => ({
          ...acc,
          [todo.priority]: (acc[todo.priority] || 0) + 1
        }),
        { high: 0, medium: 0, low: 0 }
      );
    const parts = Object.entries(priorityCounts)
      .filter(([, count]) => count > 0)
      .map(([priority, count]) => `${capitalize(priority)}: ${count}`);
    todoPriorityBreakdownEl.textContent = parts.length ? parts.join(' · ') : 'No completed tasks';
  }

}

async function handleTodoChange(event) {
  const target = event.target;
  if (target.classList.contains('todo-checkbox')) {
    const id = target.dataset.id;
    todos = todos.map((todo) =>
      todo.id === id ? { ...todo, completed: target.checked } : todo
    );
    await saveTodos(todos);
    renderTodos(true);
  } else if (target.classList.contains('priority-select')) {
    const id = target.dataset.id;
    const nextPriority = target.value;
    todos = todos.map((todo) =>
      todo.id === id ? { ...todo, priority: nextPriority } : todo
    );
    await saveTodos(todos);
    renderTodos(true);
  }
}

async function handleTodoClick(event) {
  const target = event.target;
  if (target.classList.contains('todo-delete')) {
    const id = target.dataset.id;
    todos = todos.filter((todo) => todo.id !== id);
    await saveTodos(todos);
    renderTodos(true);
  } else if (target.classList.contains('todo-edit')) {
    const id = target.dataset.id;
    const current = todos.find((todo) => todo.id === id);
    if (!current) {
      return;
    }
    const updatedTitle = prompt('Update task', current.title)?.trim();
    if (!updatedTitle) {
      return;
    }
    todos = todos.map((todo) => (todo.id === id ? { ...todo, title: updatedTitle } : todo));
    await saveTodos(todos);
    renderTodos(true);
  }
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function generateId() {
  if (crypto?.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

