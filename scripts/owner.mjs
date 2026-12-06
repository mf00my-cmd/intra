import { openDatabase, transaction } from './database.mjs';
import { hashPassword } from './password.mjs';

const command = process.argv[2];
if (command === 'status') {
  const db = openDatabase();
  try {
    console.log(db.prepare('SELECT 1 FROM owner').get() ? 'configured' : 'empty');
  } finally {
    db.close();
  }
  process.exit(0);
}

if (!['init', 'reset'].includes(command) || process.stdin.isTTY) {
  console.error('Укажите init или reset и передайте пароль через стандартный ввод.');
  process.exit(1);
}

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) {
  input += chunk;
  if (Buffer.byteLength(input) > 1026) {
    console.error('Пароль превышает 1024 байта.');
    process.exit(1);
  }
}
const password = input.replace(/\r?\n$/, '');
if (Array.from(password).length < 14 || Buffer.byteLength(password) > 1024) {
  console.error('Нужно не менее 14 символов и не более 1024 байт.');
  process.exit(1);
}

const db = openDatabase();
const hash = hashPassword(password);
try {
  transaction(db, () => {
    const exists = db.prepare('SELECT 1 FROM owner').get();
    if (Boolean(exists) !== (command === 'reset')) {
      throw new Error(command === 'init' ? 'Владелец уже настроен.' : 'Сначала настройте владельца через init.');
    }
    db.prepare('INSERT INTO owner VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash').run(hash);
    db.exec('DELETE FROM session; DELETE FROM login_limit');
  });
  console.log('Пароль владельца сохранён. Все прежние сеансы закрыты.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
