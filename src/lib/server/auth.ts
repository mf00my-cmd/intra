import { createHash, randomBytes } from 'node:crypto';
import { openDatabase, transaction } from '../../../scripts/database.mjs';
import { validPassword } from '../../../scripts/password.mjs';

export const sessionCookie = 'intra_session';
export const idle = 30 * 60 * 1000;
export const lifetime = 12 * 60 * 60 * 1000;
const loginWindow = 15 * 60 * 1000;

let database: ReturnType<typeof openDatabase> | undefined;
const db = () => database ??= openDatabase();
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function authenticate(password: string) {
  const database = db();
  return transaction(database, () => {
    const now = Date.now();
    const owner = database.prepare('SELECT password_hash FROM owner').get() as { password_hash: string } | undefined;
    if (!owner) return { status: 503 } as const;

    const limit = database.prepare('SELECT attempts, reset_at FROM login_limit').get() as
      { attempts: number; reset_at: number } | undefined;
    const active = limit && limit.reset_at > now ? limit : { attempts: 0, reset_at: now + loginWindow };
    if (active.attempts >= 5) return { status: 429 } as const;

    if (!validPassword(password, owner.password_hash)) {
      database.prepare('INSERT OR REPLACE INTO login_limit VALUES (1, ?, ?)').run(active.attempts + 1, active.reset_at);
      return { status: 401 } as const;
    }

    const token = randomBytes(32).toString('hex');
    database.exec('DELETE FROM login_limit');
    database.prepare('DELETE FROM session WHERE expires_at <= ? OR touched_at <= ?').run(now, now - idle);
    database.prepare('INSERT INTO session VALUES (?, ?, ?)').run(digest(token), now, now + lifetime);
    return { status: 200, token } as const;
  });
}

export function sessionDeadline(token: string | undefined) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const now = Date.now();
  const session = db().prepare(
    'UPDATE session SET touched_at = ? WHERE token_hash = ? AND expires_at > ? AND touched_at > ? RETURNING expires_at'
  ).get(now, digest(token), now, now - idle);
  return session ? Math.min(Number(session.expires_at), now + idle) : null;
}

export function endSession(token: string | undefined) {
  if (token) db().prepare('DELETE FROM session WHERE token_hash = ?').run(digest(token));
}
