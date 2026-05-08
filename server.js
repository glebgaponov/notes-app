const express = require('express');
const https = require('https');
const fs = require('fs');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

// ---------- 1. VAPID-ключи ----------
const vapidKeys = {
  publicKey: 'BAAgsHDfQLyBv41-5Qjxi2aGC5iGXycqgeipUazmcsOxMUlIUs-byWOf3RMrZmXqAiZQpFNTSp9ahIxyoBxFz7Q',
  privateKey: '4flzVbBUW1QEck7C6XeBczPFVX0RFZ6VmiHJ7w6SPgw'
};

webpush.setVapidDetails(
  'mailto:glebdremin@mail.ru',
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

// ---------- 2. Express ----------
const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, './')));

// ---------- 3. HTTPS сервер ----------
const sslOptions = {
  key: fs.readFileSync('./mkcert/localhost-key.pem'),
  cert: fs.readFileSync('./mkcert/localhost.pem')
};
const server = https.createServer(sslOptions, app);
const io = socketIo(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ---------- 4. Хранилища ----------
let subscriptions = [];
const reminders = new Map();

// ---------- 5. Socket.IO ----------
io.on('connection', (socket) => {
  console.log(' Клиент подключён:', socket.id);

  socket.on('newTask', (task) => {
    console.log(' newTask от клиента:', task);
    io.emit('taskAdded', task);
    const payload = JSON.stringify({ title: 'Новая задача', body: task.text, reminderId: null });
    subscriptions.forEach(sub => {
      webpush.sendNotification(sub, payload).catch(err => console.error(' Push newTask error:', err));
    });
  });

  socket.on('newReminder', (reminder) => {
    console.log('Получено newReminder:', reminder);
    const { id, text, reminderTime } = reminder;
    const now = Date.now();
    const delay = reminderTime - now;
    console.log(` Сейчас: ${new Date(now).toLocaleTimeString()}, напоминание на: ${new Date(reminderTime).toLocaleTimeString()}, задержка: ${delay} мс (${delay/1000} сек)`);
    
    if (delay <= 0) {
      console.log(' Задержка <= 0, напоминание в прошлом, игнорируем');
      return;
    }

    const timeoutId = setTimeout(() => {
      console.log('ВРЕМЯ НАСТАЛО! Отправляем push для заметки:', text);
      const payload = JSON.stringify({ title: '!!! Напоминание', body: text, reminderId: id });
      if (subscriptions.length === 0) {
        console.log('⚠️ Нет активных подписок!');
      }
      subscriptions.forEach((sub, idx) => {
        console.log(`📨 Отправка подписке #${idx+1}, endpoint: ${sub.endpoint.substring(0, 50)}...`);
        webpush.sendNotification(sub, payload)
          .then(() => console.log('Push уведомление успешно отправлено'))
          .catch(err => console.error('Ошибка отправки push:', err));
      });
      reminders.delete(id);
    }, delay);

    reminders.set(id, { timeoutId, text, reminderTime });
    console.log(` Напоминание запланировано, id=${id}, активных напоминаний: ${reminders.size}`);
  });

  socket.on('disconnect', () => {
    console.log(' Клиент отключён:', socket.id);
  });
});

// ---------- 6. Эндпоинты подписок ----------
app.post('/subscribe', (req, res) => {
  subscriptions.push(req.body);
  console.log(`📌 Новая push-подписка, всего: ${subscriptions.length}`);
  res.status(201).json({ message: 'Подписка сохранена' });
});

app.post('/unsubscribe', (req, res) => {
  const { endpoint } = req.body;
  subscriptions = subscriptions.filter(sub => sub.endpoint !== endpoint);
  console.log(`🔕 Отписка, осталось подписок: ${subscriptions.length}`);
  res.status(200).json({ message: 'Подписка удалена' });
});

// ---------- 7. Snooze ----------
app.post('/snooze', (req, res) => {
  const reminderId = parseInt(req.query.reminderId, 10);
  console.log(`⏏️ Запрос snooze для reminderId=${reminderId}`);
  if (!reminderId || !reminders.has(reminderId)) {
    console.log(` Напоминание ${reminderId} не найдено`);
    return res.status(400).json({ error: 'Reminder not found' });
  }

  const reminder = reminders.get(reminderId);
  clearTimeout(reminder.timeoutId);
  const newDelay = 5 * 60 * 1000;
  const newTimeoutId = setTimeout(() => {
    console.log(` Отложенное напоминание для id=${reminderId}: ${reminder.text}`);
    const payload = JSON.stringify({ title: 'Напоминание отложено', body: reminder.text, reminderId: reminderId });
    subscriptions.forEach(sub => {
      webpush.sendNotification(sub, payload).catch(err => console.error('Push error (snooze):', err));
    });
    reminders.delete(reminderId);
  }, newDelay);

  reminders.set(reminderId, { timeoutId: newTimeoutId, text: reminder.text, reminderTime: Date.now() + newDelay });
  console.log(` Напоминание ${reminderId} отложено на 5 минут`);
  res.status(200).json({ message: 'Reminder snoozed for 5 minutes' });
});

// ---------- 8. Запуск ----------
const PORT = 3000;
server.listen(PORT, () => {
  console.log(` Сервер запущен на https://localhost:${PORT}`);
});