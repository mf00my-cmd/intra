import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { KnowledgeError } from './knowledge-objects';

export const taskId = z.string().regex(/^[a-z0-9-]{1,48}$/);
export const taskStates = ['active','archive','trash'] as const;
export const recurrenceKinds = ['none','daily','weekly','monthly'] as const;
export const taskStatuses = ['todo','doing','done'] as const;
export const taskCommands = [
  z.object({ action: z.literal('taskSave'), id: taskId.optional(), title: z.string().trim().min(1).max(180),
    description: z.string().trim().max(8000), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(), timezone: z.string().min(1).max(80),
    priority: z.number().int().min(0).max(3),
    parent: taskId.nullable().optional(), recurrence: z.enum(recurrenceKinds).default('none'),
    reminder: z.number().int().min(0).max(10080).nullable().default(null) }),
  z.object({ action: z.literal('taskStatus'), id: taskId, status: z.enum(taskStatuses) }),
  z.object({ action: z.literal('taskState'), id: taskId, state: z.enum(taskStates) }),
  z.object({ action: z.literal('taskPin'), id: taskId, pinned: z.boolean() }),
  z.object({ action: z.literal('taskErase'), id: taskId, confirm: z.literal(true) })
] as const;
type TaskCommand = z.infer<typeof taskCommands[number]>;
export type Task = {
  id: string; title: string; description: string; due_at: number | null; due_day: string | null;
  timezone: string; priority: number; status: typeof taskStatuses[number]; state: typeof taskStates[number];
  parent_task: string | null; recurrence: typeof recurrenceKinds[number]; reminder_minutes: number | null;
  before_trash: 'active' | 'archive'; pinned: number; created_at: number; updated_at: number; completed_at: number | null;
};

export function taskTimezone(value?: string | null) {
  try { return value ? new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone : 'Europe/Moscow'; }
  catch { return 'Europe/Moscow'; }
}

export function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day && day >= '1900-01-01' && day < '9999-12-31';
}

export function localTime(day: string, time: string, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
  function shown(at: number) {
    const fields = Object.fromEntries(parts.formatToParts(at).map(({ type,value }) => [type,value]));
    return fields.year + '-' + fields.month + '-' + fields.day + 'T' + fields.hour + ':' + fields.minute;
  }
  const input = day + 'T' + time;
  const target = Date.parse(input + 'Z');
  let at = target;
  for (let count = 0; count < 4; count++) {
    const value = shown(at);
    if (value === input) return at;
    at += target - Date.parse(value + 'Z');
  }
  throw new KnowledgeError(422, 'Это время отсутствует в часовом поясе ' + timezone + '.');
}

export function getTask(id: string) {
  return db().prepare('SELECT * FROM task WHERE id=?').get(id) as Task | undefined;
}

export function mutateTask(command: TaskCommand) {
  const now = Date.now();
  const id = command.action === 'taskSave' ? command.id ?? randomUUID() : command.id;
  const task = getTask(id);
  if (!task && (command.action !== 'taskSave' || command.id)) throw new KnowledgeError(404, 'Задача не найдена.');
  if (command.action === 'taskSave') {
    if (task?.state === 'trash') throw new KnowledgeError(409, 'Сначала восстановите задачу.');
    let timezone: string;
    try { timezone = new Intl.DateTimeFormat('en', { timeZone: command.timezone }).resolvedOptions().timeZone; }
    catch { throw new KnowledgeError(422, 'Неверный часовой пояс.'); }
    if ((command.day && !validDay(command.day)) || (command.time && !command.day)) throw new KnowledgeError(422, 'Проверьте дату.');
    if ((command.recurrence !== 'none' || command.reminder !== null) && !command.day) {
      throw new KnowledgeError(422,'Для повторения или напоминания нужна дата.');
    }
    const parent = command.parent === undefined ? task?.parent_task ?? null : command.parent;
    if (parent) {
      if (!getTask(parent) || getTask(parent)?.state === 'trash') throw new KnowledgeError(404,'Родительская задача не найдена.');
      if (db().prepare(`WITH RECURSIVE tree(id) AS (
        SELECT ? UNION SELECT t.id FROM task t JOIN tree p ON t.parent_task=p.id
      ) SELECT 1 FROM tree WHERE id=?`).get(id,parent)) throw new KnowledgeError(409,'Подзадача не может ссылаться на себя или потомка.');
    }
    const at = command.day && command.time ? localTime(command.day,command.time,timezone) : null;
    db().prepare(`INSERT INTO task(id,title,description,due_at,due_day,timezone,priority,created_at,updated_at,parent_task,recurrence,reminder_minutes)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,
      due_at=excluded.due_at,due_day=excluded.due_day,timezone=excluded.timezone,priority=excluded.priority,updated_at=excluded.updated_at,
      parent_task=excluded.parent_task,recurrence=excluded.recurrence,reminder_minutes=excluded.reminder_minutes`)
      .run(id,command.title,command.description,at,command.day,timezone,command.priority,now,now,parent,command.recurrence,command.reminder);
    return { id };
  }
  if (!task) return {};
  switch (command.action) {
    case 'taskStatus':
      if (task.state !== 'active') throw new KnowledgeError(409, 'Сначала восстановите задачу.');
      if (task.status !== command.status) db().prepare('UPDATE task SET status=?,completed_at=?,updated_at=? WHERE id=?')
        .run(command.status, command.status === 'done' ? now : null, now, id);
      if (task.status !== 'done' && command.status === 'done') nextOccurrence(task,now);
      break;
    case 'taskState': {
      if (task.state === 'trash' && command.state !== 'active') throw new KnowledgeError(409, 'Сначала восстановите задачу.');
      const state = task.state === 'trash' ? task.before_trash : command.state;
      db().prepare(`UPDATE task SET state=?,before_trash=CASE WHEN ?='trash' THEN state ELSE before_trash END,updated_at=? WHERE id=?`)
        .run(state,state,now,id);
      break;
    }
    case 'taskPin':
      if (task.state !== 'active') throw new KnowledgeError(409, 'Сначала восстановите задачу.');
      db().prepare('UPDATE task SET pinned=? WHERE id=?').run(Number(command.pinned),id);
      break;
    case 'taskErase':
      if (task.state !== 'trash') throw new KnowledgeError(409, 'Сначала переместите задачу в корзину.');
      db().prepare('DELETE FROM task WHERE id=?').run(id);
      break;
  }
  return { id };
}

function nextOccurrence(task: Task, now: number) {
  if (!task.due_day || task.recurrence === 'none') return;
  const date = new Date(task.due_day + 'T12:00:00Z');
  if (task.recurrence === 'monthly') {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth()+1);
    const last = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(day,last));
  } else date.setUTCDate(date.getUTCDate() + (task.recurrence === 'weekly' ? 7 : 1));
  const next = date.toISOString().slice(0,10);
  if (!validDay(next)) return;
  let at: number | null = null;
  if (task.due_at !== null) {
    const time = new Intl.DateTimeFormat('en-GB',{ timeZone:task.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23' }).format(task.due_at);
    try { at = localTime(next,time,task.timezone); } catch { /* A missing DST time remains a date-only task. */ }
  }
  db().prepare(`INSERT INTO task(id,title,description,due_at,due_day,timezone,priority,parent_task,recurrence,
    occurrence_of,reminder_minutes,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
    .run(randomUUID(),task.title,task.description,at,next,task.timezone,task.priority,task.parent_task,task.recurrence,
      task.id,task.reminder_minutes,now,now);
}

const summary = 'id,title,due_at,due_day,priority,pinned,state,status,updated_at';

export const childTasks = (id: string) => db().prepare(`SELECT ${summary} FROM task WHERE parent_task=? AND state='active' ORDER BY status='done',pinned DESC,created_at,id LIMIT 100`).all(id) as Task[];

export function tasksByState(state: 'archive'|'trash', page: number) {
  const rows = db().prepare(`SELECT ${summary} FROM task WHERE state=? ORDER BY updated_at DESC,id LIMIT 21 OFFSET ?`)
    .all(state,(page - 1)*20) as Task[];
  return { items:rows.slice(0,20), more:rows.length > 20 };
}
export const pinnedTasks = () => db().prepare(`SELECT ${summary} FROM task WHERE state='active' AND pinned=1 ORDER BY updated_at DESC,id LIMIT 100`).all() as Task[];

export function searchTasks(query: string, state: string, page: number) {
  const terms = query.match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0,12);
  if (!terms?.length) return { items: [] as Task[], more: false };
  const rows = db().prepare(`SELECT t.* FROM task_fts f JOIN task t ON t.rowid=f.rowid
    WHERE task_fts MATCH ? AND t.state!='trash' AND (?='both' OR t.state=?)
    ORDER BY t.pinned DESC,bm25(task_fts),t.id LIMIT 21 OFFSET ?`)
    .all(terms.map((term) => '"' + term + '"*').join(' AND '),state,state,(page-1)*20) as Task[];
  return { items: rows.slice(0,20), more: rows.length > 20 };
}

export function dayInZone(at: number, timezone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year:'numeric',month:'2-digit',day:'2-digit' }).format(at);
}

export function calendarTasks(start: string, end: string, selected: string, timezone: string, overduePage: number, undatedPage: number) {
  const today = dayInZone(Date.now(),timezone);
  const day = (item: Pick<Task,'due_at'|'due_day'>) => item.due_at === null ? item.due_day : dayInZone(item.due_at, timezone);
  const dated = db().prepare(`SELECT id,due_at,due_day,status,priority FROM task WHERE state='active' AND due_day BETWEEN date(?,'-1 day') AND date(?,'+1 day')
    ORDER BY due_day,due_at,id`).all(start,end) as Pick<Task,'id'|'due_at'|'due_day'|'status'|'priority'>[];
  const indicators: Record<string, number> = {};
  for (const task of dated) {
    const date = day(task);
    if (!date || date < start || date > end) continue;
    const level = task.status === 'done' ? 0 : Math.max(1,task.priority);
    indicators[date] = Math.max(indicators[date] ?? 0,level);
  }
  const selectedIds = dated.filter((item) => day(item) === selected).map(({ id }) => id);
  const selectedTasks = db().prepare(`SELECT ${summary} FROM task
    WHERE id IN (SELECT value FROM json_each(?)) ORDER BY pinned DESC,due_at,priority DESC,id`)
    .all(JSON.stringify(selectedIds)) as Task[];
  const overdue = db().prepare(`SELECT ${summary} FROM task WHERE state='active' AND status!='done' AND
    (due_at<? OR (due_at IS NULL AND due_day<?)) ORDER BY pinned DESC,due_day,due_at,id LIMIT 31 OFFSET ?`)
    .all(Date.now(),today,(overduePage - 1)*30) as Task[];
  const undated = db().prepare(`SELECT ${summary} FROM task WHERE state='active' AND due_day IS NULL AND (parent_task IS NULL OR parent_task NOT IN (SELECT id FROM task WHERE state='active')) ORDER BY status='done',pinned DESC,priority DESC,id LIMIT 31 OFFSET ?`).all((undatedPage - 1)*30) as Task[];
  const now = Date.now();
  const reminders = db().prepare(`SELECT ${summary} FROM task WHERE state='active' AND status!='done' AND reminder_minutes IS NOT NULL AND (
      (due_at>=? AND due_at-reminder_minutes*60000<=?) OR (due_at IS NULL AND due_day=?)
    ) ORDER BY pinned DESC,due_day,due_at,id LIMIT 100`).all(now,now,today) as Task[];
  return { today, indicators, reminders, selectedTasks:selectedTasks.filter((task) => task.status !== 'done'),
    completed:selectedTasks.filter((task) => task.status === 'done'), overdue:overdue.slice(0,30), undated:undated.slice(0,30),
    overdueMore:overdue.length > 30, undatedMore:undated.length > 30 };
}
