// ---------- Глобальные переменные ----------
const socket = io('https://localhost:3000');  // подключаемся к серверу
let currentPage = 'home';                     // текущая загруженная страница

// ---------- DOM элементы (заполнятся после загрузки контента) ----------
let notesList, noteForm, noteInput, reminderForm, reminderText, reminderTime;

// ---------- Вспомогательные функции ----------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Загрузка заметок из localStorage
function loadNotes() {
  if (!notesList) return;
  const notes = JSON.parse(localStorage.getItem('notes') || '[]');
  notesList.innerHTML = notes.map(note => {
    let reminderHtml = '';
    if (note.reminder) {
      const date = new Date(note.reminder);
      reminderHtml = `<br><small>🔔 Напоминание: ${date.toLocaleString()}</small>`;
    }
    return `<li class="card" style="margin-bottom: 0.5rem; padding: 0.5rem;">
              ${note.text}${reminderHtml}
            </li>`;
  }).join('');
}

// Добавление обычной заметки (без напоминания)
function addNote(text) {
  const notes = JSON.parse(localStorage.getItem('notes') || '[]');
  const newNote = { id: Date.now(), text, reminder: null };
  notes.push(newNote);
  localStorage.setItem('notes', JSON.stringify(notes));
  loadNotes();
  socket.emit('newTask', { text });
}

// Добавление заметки с напоминанием
function addReminder(text, reminderTimestamp) {
  const notes = JSON.parse(localStorage.getItem('notes') || '[]');
  const id = Date.now();
  const newNote = { id, text, reminder: reminderTimestamp };
  notes.push(newNote);
  localStorage.setItem('notes', JSON.stringify(notes));
  loadNotes();
  socket.emit('newReminder', { id, text, reminderTime: reminderTimestamp });
}

// ---------- Push-подписка / отписка ----------
async function subscribeToPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array('BAAgsHDfQLyBv41-5Qjxi2aGC5iGXycqgeipUazmcsOxMUlIUs-byWOf3RMrZmXqAiZQpFNTSp9ahIxyoBxFz7Q')
    });
    await fetch('/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(subscription)
    });
    console.log('Подписка на push отправлена');
  } catch (err) {
    console.error('Ошибка подписки на push:', err);
  }
}

async function unsubscribeFromPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await fetch('/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint })
    });
    await subscription.unsubscribe();
    console.log(' Отписка выполнена');
  }
}

// ---------- Загрузка динамического контента (App Shell) ----------
async function loadPage(page) {
  try {
    const response = await fetch(`/content/${page}.html`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text();
    document.getElementById('app-content').innerHTML = html;
  } catch (err) {
    console.error('Ошибка загрузки страницы:', err);
    document.getElementById('app-content').innerHTML = '<p>Не удалось загрузить контент.</p>';
    return;
  }

  // Перепривязываем DOM-элементы после загрузки HTML
  notesList = document.getElementById('notes-list');
  noteForm = document.getElementById('note-form');
  noteInput = document.getElementById('note-input');
  reminderForm = document.getElementById('reminder-form');
  reminderText = document.getElementById('reminder-text');
  reminderTime = document.getElementById('reminder-time');

  if (noteForm) {
    noteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = noteInput.value.trim();
      if (text) {
        addNote(text);
        noteInput.value = '';
      }
    });
  }

  if (reminderForm) {
    reminderForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = reminderText.value.trim();
      const datetime = reminderTime.value;
      if (text && datetime) {
        const timestamp = new Date(datetime).getTime();
        if (timestamp > Date.now()) {
          addReminder(text, timestamp);
          reminderText.value = '';
          reminderTime.value = '';
        } else {
          alert('Дата и время напоминания должны быть в будущем.');
        }
      }
    });
  }

  loadNotes();
}

// ---------- Обработчики навигации (с проверками существования кнопок) ----------
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');

if (homeBtn) {
  homeBtn.addEventListener('click', () => {
    currentPage = 'home';
    loadPage('home');
    homeBtn.classList.add('active');
    if (aboutBtn) aboutBtn.classList.remove('active');
  });
}

if (aboutBtn) {
  aboutBtn.addEventListener('click', () => {
    currentPage = 'about';
    loadPage('about');
    aboutBtn.classList.add('active');
    if (homeBtn) homeBtn.classList.remove('active');
  });
}

// ---------- WebSocket: получение уведомления о новой задаче от другого клиента ----------
socket.on('taskAdded', (task) => {
  const notifDiv = document.createElement('div');
  notifDiv.textContent = `✨ Новая задача: ${task.text}`;
  notifDiv.style.cssText = `position: fixed; top: 10px; right: 10px; background: #4285f4; color: white; padding: 1rem; border-radius: 5px; z-index: 1000;`;
  document.body.appendChild(notifDiv);
  setTimeout(() => notifDiv.remove(), 3000);
});

// ---------- Регистрация Service Worker и управление push-кнопками ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      console.log(' Service Worker зарегистрирован', reg);

      const enableBtn = document.getElementById('enable-push');
      const disableBtn = document.getElementById('disable-push');

      // Если кнопок нет в DOM – выходим (не ошибка, просто нет UI для push)
      if (!enableBtn || !disableBtn) {
        console.warn('Кнопки включения/отключения уведомлений не найдены в DOM');
        return;
      }

      const subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        enableBtn.style.display = 'none';
        disableBtn.style.display = 'inline-block';
      }

      enableBtn.addEventListener('click', async () => {
        if (Notification.permission === 'denied') {
          alert('Уведомления запрещены в настройках браузера.');
          return;
        }
        if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          if (permission !== 'granted') {
            alert('Необходимо разрешить уведомления.');
            return;
          }
        }
        await subscribeToPush();
        enableBtn.style.display = 'none';
        disableBtn.style.display = 'inline-block';
      });

      disableBtn.addEventListener('click', async () => {
        await unsubscribeFromPush();
        disableBtn.style.display = 'none';
        enableBtn.style.display = 'inline-block';
      });
    } catch (err) {
      console.error(' Ошибка регистрации SW:', err);
    }
  });
}

// Первоначальная загрузка главной страницы
loadPage('home');