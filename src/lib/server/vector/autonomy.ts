import { db } from '../db';
import { transaction } from '../../../../scripts/database.mjs';
import { settings, readVectorSource, type AnalysisSpec } from './context';
import type { SourceRef } from '../../library/vector';

const sourceFilter = `(kind IN ('entry','task','material','section') OR (kind='vector' AND EXISTS
 (SELECT 1 FROM vector_item i WHERE i.id=object_id AND i.kind='direction' AND i.origin='owner')))`;
const changes = ['created','edited','moved','linked','unlinked','archived','restored','version_restored'];

// Both cursors and work items advance atomically. A failed enqueue leaves the source ready for a later tick.
export function scanSources(now:number) {
  return transaction(db(),() => {
    const database = db();
    const scan = database.prepare('SELECT * FROM vector_scan WHERE id=1').get()!;
    const save = database.prepare(`INSERT INTO vector_study(kind,source_id,ready_at,baseline)
      SELECT kind,object_id,?,? FROM knowledge_object WHERE kind=? AND object_id=? AND ${sourceFilter}
      ON CONFLICT(kind,source_id) DO UPDATE SET ready_at=CASE WHEN excluded.baseline=1 THEN ready_at ELSE max(ready_at,excluded.ready_at) END,
      baseline=min(baseline,excluded.baseline),
      next_offset=CASE WHEN excluded.baseline=0 THEN 0 ELSE next_offset END`);
    if (!scan.baseline_done) {
      const objects = database.prepare(`SELECT rowid,kind,object_id FROM knowledge_object WHERE rowid>? AND ${sourceFilter}
        ORDER BY rowid LIMIT 24`).all(scan.baseline_cursor);
      for (const row of objects) save.run(now,1,row.kind,row.object_id);
      database.prepare('UPDATE vector_scan SET baseline_cursor=?,baseline_done=? WHERE id=1')
        .run(objects.at(-1)?.rowid ?? scan.baseline_cursor,Number(objects.length<24));
    }
    const events = database.prepare('SELECT * FROM knowledge_event WHERE id>? ORDER BY id LIMIT 120').all(scan.event_cursor);
    for (const row of events) {
      if (!changes.includes(String(row.action)) || Number(row.at)<Number(settings().autonomy_at)) continue;
      save.run(Math.max(now,Number(row.at)+120000),0,row.object_kind,row.object_id);
      if (row.related_kind) save.run(Math.max(now,Number(row.at)+120000),0,row.related_kind,row.related_id);
    }
    if (events.length) database.prepare('UPDATE vector_scan SET event_cursor=? WHERE id=1').run(events.at(-1)!.id);
  });
}

export function scheduleAutonomy(ready:boolean,enqueue:(spec:AnalysisSpec,baseline:boolean)=>unknown,now=Date.now(),byteLimit=5100) {
  const preferences = settings();
  if (!ready || !preferences.external || !preferences.automatic || !preferences.autonomy_at || preferences.paused) return;
  const database = db();
  const scanAgain = database.prepare('SELECT baseline_done FROM vector_scan WHERE id=1').get()?.baseline_done;
  if (!scanAgain || database.prepare('SELECT 1 FROM knowledge_event WHERE id>(SELECT event_cursor FROM vector_scan) LIMIT 1').get()) scanSources(now);

  const date = new Date(now);
  const month = Date.UTC(date.getUTCFullYear(),date.getUTCMonth());
  database.prepare(`UPDATE vector_job SET state='queued',error=NULL,lease_until=NULL,attempts=0,updated_at=?
    WHERE state='blocked' AND error='budget' AND automatic=1 AND updated_at<?`).run(now,month);
  if (database.prepare(`SELECT 1 FROM vector_job WHERE automatic=1 AND (state IN ('queued','running') OR state='blocked')
    AND (baseline=0 OR NOT EXISTS (SELECT 1 FROM vector_study WHERE baseline=0 AND ready_at<=?))
    LIMIT 1`).get(now)) return;
  // Back off after a provider failure to avoid draining the budget on a broken integration.
  if (database.prepare(`SELECT 1 FROM vector_job WHERE automatic=1 AND state='failed' AND error IN ('provider','rate','network','timeout','configuration','response')
    AND updated_at>? LIMIT 1`).get(now-300000)) return;
  const rows = database.prepare('SELECT kind,source_id id,baseline,next_offset FROM vector_study WHERE ready_at<=? ORDER BY baseline,ready_at,kind,source_id LIMIT 16')
    .all(now) as (SourceRef & {baseline:number;next_offset:number})[];
  for (const root of rows) {
    const source = readVectorSource(root,true);
    if (source?.mode==='full' && (!root.baseline || source.text.trim())) {
      const ref = {kind:root.kind,id:root.id};
      const start = root.next_offset;
      const length = Math.min(1600,Math.max(64,Math.floor((byteLimit-1100)/4)));
      enqueue({root:ref,question:'',selected:[{source:ref,start,length}]},Boolean(root.baseline));
      const next = start+length;
      if (next<source.text.length && start<64000) {
        database.prepare('UPDATE vector_study SET next_offset=?,ready_at=? WHERE kind=? AND source_id=?')
          .run(Math.min(next,64000),now+1,ref.kind,ref.id);
      } else {
        database.prepare('DELETE FROM vector_study WHERE kind=? AND source_id=?').run(ref.kind,ref.id);
      }
      break;
    }
    database.prepare('DELETE FROM vector_study WHERE kind=? AND source_id=?').run(root.kind,root.id);
  }
}

export function autonomyProgress() {
  return db().prepare(`SELECT baseline_done, (SELECT count(*) FROM vector_study) pending,
    (SELECT count(*) FROM vector_job WHERE automatic=1 AND state='done') studied,
    (SELECT max(updated_at) FROM vector_job WHERE automatic=1 AND state='done') last
    FROM vector_scan WHERE id=1`).get();
}
