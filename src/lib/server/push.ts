import { generateVAPIDKeys, sendNotification } from 'web-push';
import { z } from 'zod';
import { db } from './db';
import { dayInZone,localTime,type Task } from './tasks';
import { reapDetached } from './attachments';

const hosts = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com']);
const endpoint = z.url({protocol:/^https$/}).max(2048).refine((value) => {
  const url = new URL(value);
  return !url.port && !url.username && !url.password && (hosts.has(url.hostname) || url.hostname.endsWith('.notify.windows.com'));
});
const schema = z.discriminatedUnion('action',[
  z.object({action:z.literal('enable'),endpoint,keys:z.object({
    p256dh:z.string().regex(/^[A-Za-z0-9_-]{87}$/),auth:z.string().regex(/^[A-Za-z0-9_-]{22}$/)
  }),lead:z.number().int().min(0).max(10080)}),
  z.object({action:z.literal('disable'),endpoint}),
  z.object({action:z.literal('status'),endpoint})
]);
export const pushCommand = schema;
const key = () => {
  let stored = db().prepare('SELECT public_key,private_key FROM push_key WHERE id=1').get();
  if (!stored) {
    const generated = generateVAPIDKeys();
    db().prepare('INSERT OR IGNORE INTO push_key VALUES(1,?,?)').run(generated.publicKey,generated.privateKey);
    stored = db().prepare('SELECT public_key,private_key FROM push_key WHERE id=1').get()!;
  }
  return {publicKey:String(stored.public_key),privateKey:String(stored.private_key)};
};
export const pushPublicKey = () => key().publicKey;
export function changePush(command:z.infer<typeof schema>) {
  if (command.action === 'enable') {
    db().prepare(`INSERT INTO push_subscription VALUES(?,?,?,?,?) ON CONFLICT(endpoint)
      DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,lead_minutes=excluded.lead_minutes`)
      .run(command.endpoint,command.keys.p256dh,command.keys.auth,command.lead,Date.now());
  } else if (command.action === 'disable') {
    db().prepare('DELETE FROM push_subscription WHERE endpoint=?').run(command.endpoint);
  }
  const subscription = db().prepare('SELECT lead_minutes FROM push_subscription WHERE endpoint=?').get(command.endpoint);
  return {enabled:Boolean(subscription),lead:subscription?.lead_minutes ?? 15};
}

type Subscription = {endpoint:string;p256dh:string;auth:string;lead_minutes:number;added_at:number};
export function duePush(now:number,subscription: Pick<Subscription,'lead_minutes'|'added_at'>,task: Pick<Task,'due_at'|'due_day'|'timezone'|'reminder_minutes'>) {
  if (!task.due_day) return undefined;
  const due = task.due_at ?? localTime(task.due_day,'09:00',task.timezone);
  const scheduled = due - (task.reminder_minutes ?? subscription.lead_minutes) * 60000;
  if (scheduled > now || due < now - 60 * 60 * 1000 || due < subscription.added_at) return undefined;
  return String(due);
}

let running = false;
let cleanupAt = 0;
async function dispatch() {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    const database = db();
    if (now >= cleanupAt) {
      await reapDetached();
      cleanupAt = now + 60 * 60 * 1000;
    }
    const subscriptions = database.prepare('SELECT * FROM push_subscription').all() as Subscription[];
    if (!subscriptions.length) return;
    const preferences = database.prepare('SELECT vector_push,autonomy_at,external FROM vector_settings WHERE id=1').get();
    if (preferences?.vector_push && preferences.autonomy_at && preferences.external) {
      const claim = database.prepare('INSERT OR IGNORE INTO vector_push_attempt VALUES(?,?)');
      const claimRevision = database.prepare('INSERT OR IGNORE INTO vector_attention_attempt VALUES(?,?)');
      const candidates = database.prepare(`SELECT n.item_id,n.created_at AS event_at,NULL attention FROM vector_notification n JOIN vector_item i ON i.id=n.item_id
        WHERE n.created_at>? AND i.publication=1 AND i.state='new' AND NOT i.review
        UNION ALL SELECT a.item_id,a.created_at,a.id attention FROM vector_attention a JOIN vector_item i ON i.id=a.item_id
          JOIN vector_version v ON v.id=a.version_id AND v.scrubbed=0
        WHERE a.created_at>? AND i.publication=1 AND i.state NOT IN ('irrelevant','accounted') AND NOT i.review
        ORDER BY event_at DESC LIMIT 10`).all(now-2*60*60*1000,now-2*60*60*1000);
      const vapidDetails = {...key(),subject:'https://'+new URL(process.env.ORIGIN ?? 'https://intra.invalid').hostname};
      for (const subscription of subscriptions) {
        for (const item of candidates) {
          if (Number(item.event_at)<subscription.added_at || !(item.attention ? claimRevision.run(subscription.endpoint,item.attention) : claim.run(subscription.endpoint,item.item_id)).changes) continue;
          try {
            await sendNotification({endpoint:subscription.endpoint,keys:{auth:subscription.auth,p256dh:subscription.p256dh}},
              JSON.stringify({type:'vector'}),{vapidDetails,TTL:900,timeout:5000});
          } catch (reason) {
            if ([404,410].includes((reason as {statusCode?:number}).statusCode ?? 0)) {
              database.prepare('DELETE FROM push_subscription WHERE endpoint=?').run(subscription.endpoint);
              break;
            }
          }
          break;
        }
      }
    }
    const min = dayInZone(now - 2*86400000,'UTC');
    const max = dayInZone(now + 9*86400000,'UTC');
    const tasks = database.prepare(`SELECT id,due_at,due_day,timezone,reminder_minutes FROM task
        WHERE state='active' AND status!='done' AND due_day BETWEEN ? AND ? ORDER BY due_day,due_at,id`).all(min,max) as Task[];
    const claim = database.prepare("INSERT OR IGNORE INTO push_attempt VALUES(?,?,?,'claimed')");
    const mark = database.prepare('UPDATE push_attempt SET outcome=? WHERE endpoint=? AND task_id=? AND due_key=?');
    const vapid = {...key(),subject:'https://'+ (new URL(process.env.ORIGIN ?? 'https://intra.invalid').hostname)};
    let sent = 0;
    for (const subscription of subscriptions) {
      for (const task of tasks) {
        const due = duePush(now,subscription,task);
        if (!due || !claim.run(subscription.endpoint,task.id,due).changes) continue;
        try {
          await sendNotification({endpoint:subscription.endpoint,keys:{auth:subscription.auth,p256dh:subscription.p256dh}},
            JSON.stringify({id:task.id,due}), {vapidDetails:vapid,TTL:900,timeout:5000});
          mark.run('accepted',subscription.endpoint,task.id,due);
        } catch (reason) {
          const status = (reason as {statusCode?:number}).statusCode;
          mark.run('failed',subscription.endpoint,task.id,due);
          if (status === 404 || status === 410) {
            database.prepare('DELETE FROM push_subscription WHERE endpoint=?').run(subscription.endpoint);
            break;
          }
        }
        if (++sent >= 10) return;
      }
    }
  } catch {
    console.error('INTRA: проверка напоминаний не завершена.');
  } finally { running = false; }
}

export function startPush() {
  const timer = setInterval(() => { void dispatch(); },30_000);
  timer.unref();
}
