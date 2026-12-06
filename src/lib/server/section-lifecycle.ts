import { db } from './db';
import { retireUnlinked } from './attachments';
import { KnowledgeError } from './knowledge-objects';

const protectedIds = ['notes', 'tasks', 'materials', 'other'];
const subtree = `WITH RECURSIVE branch(id) AS (
  SELECT ? UNION SELECT s.id FROM section s JOIN branch b ON s.parent_id=b.id
)`;

export function branchSize(id: string) {
  return db().prepare(`${subtree} SELECT
    (SELECT count(*) FROM branch) sections,
    (SELECT count(*) FROM entry WHERE section_id IN (SELECT id FROM branch) AND state!='trash') notes`).get(id);
}

export function setVisibility(id: string, visibility: 'visible' | 'hidden' | 'trash') {
  if (protectedIds.includes(id)) throw new KnowledgeError(409, 'Системный раздел защищён.');
  const result = db().prepare(`UPDATE section SET visibility=CASE WHEN visibility='trash' AND ?='visible'
    THEN before_trash_visibility ELSE ? END,
    before_trash_visibility=CASE WHEN ?='trash' AND visibility!='trash' THEN visibility ELSE before_trash_visibility END WHERE id=?`)
    .run(visibility,visibility,visibility,id);
  if (!result.changes) throw new KnowledgeError(404, 'Раздел не найден.');
}

export function specialSections(visibility: 'hidden' | 'trash') {
  return db().prepare('SELECT id,name,icon FROM section WHERE visibility=? ORDER BY name,id').all(visibility) as
    { id: string; name: string; icon: string }[];
}

export function trashCount() {
  return Number(db().prepare(`WITH RECURSIVE branch(id) AS (
    SELECT id FROM section WHERE visibility='trash'
    UNION SELECT s.id FROM section s JOIN branch p ON s.parent_id=p.id
  ) SELECT (SELECT count(*) FROM branch) +
    (SELECT count(*) FROM entry WHERE state='trash' OR section_id IN (SELECT id FROM branch)) +
    (SELECT count(*) FROM task WHERE state='trash') +
    (SELECT count(*) FROM material WHERE state='trash') + (SELECT count(*) FROM material_folder WHERE state='trash') total`).get()?.total);
}

export function emptyTrash() {
  // Retain every original still referenced from outside the discarded physical branches.
  const database = db();
  database.exec(`
    CREATE TEMP TABLE trash_section(id TEXT PRIMARY KEY);
    INSERT INTO trash_section WITH RECURSIVE branch(id) AS (
      SELECT id FROM section WHERE visibility='trash'
      UNION SELECT s.id FROM section s JOIN branch b ON s.parent_id=b.id
    ) SELECT id FROM branch;
    CREATE TEMP TABLE trash_entry(id TEXT PRIMARY KEY);
    INSERT INTO trash_entry SELECT id FROM entry
      WHERE state='trash' OR section_id IN (SELECT id FROM trash_section);

    CREATE TEMP TABLE retain_object(kind TEXT,id TEXT,PRIMARY KEY(kind,id));
    INSERT INTO retain_object WITH RECURSIVE
    affected(kind,id) AS (
      SELECT 'section',id FROM trash_section UNION ALL SELECT 'entry',id FROM trash_entry
    ),
    joint(source_kind,source_id,target_kind,target_id) AS (
      SELECT source_kind,source_id,target_kind,target_id FROM knowledge_connection
      UNION SELECT target_kind,target_id,source_kind,source_id FROM knowledge_connection WHERE relation='semantic'
      UNION SELECT 'entry',source,'entry',target FROM entry_link
      UNION SELECT 'section',parent_id,'section',id FROM section WHERE parent_id IS NOT NULL
      UNION SELECT 'section',section_id,'entry',id FROM entry WHERE state!='trash'
    ),
    keep(kind,id) AS (
      SELECT 'section',id FROM trash_section WHERE id IN (SELECT id FROM visible_section)
      UNION SELECT j.target_kind,j.target_id FROM joint j JOIN affected a ON a.kind=j.target_kind AND a.id=j.target_id
        WHERE NOT (j.source_kind='section' AND (
          (j.target_kind='section' AND EXISTS(SELECT 1 FROM section WHERE id=j.target_id AND parent_id=j.source_id)) OR
          (j.target_kind='entry' AND EXISTS(SELECT 1 FROM entry WHERE id=j.target_id AND section_id=j.source_id))
        )) AND NOT EXISTS (SELECT 1 FROM affected o WHERE o.kind=j.source_kind AND o.id=j.source_id)
          AND (j.source_kind!='task' OR EXISTS(SELECT 1 FROM task WHERE id=j.source_id AND state!='trash'))
      UNION SELECT j.target_kind,j.target_id FROM keep k JOIN joint j ON j.source_kind=k.kind AND j.source_id=k.id
        JOIN affected a ON a.kind=j.target_kind AND a.id=j.target_id
    ) SELECT kind,id FROM keep;

    UPDATE section SET parent_id='notes',visibility=CASE WHEN visibility='trash' THEN before_trash_visibility ELSE visibility END
      WHERE id IN (SELECT id FROM retain_object WHERE kind='section')
        AND parent_id IN (SELECT id FROM trash_section EXCEPT SELECT id FROM retain_object WHERE kind='section');
    UPDATE section SET visibility=before_trash_visibility WHERE id IN (SELECT id FROM retain_object WHERE kind='section') AND visibility='trash';
    DELETE FROM trash_section WHERE id IN (SELECT id FROM retain_object WHERE kind='section');

    UPDATE entry SET section_id=CASE WHEN section_id IN (SELECT id FROM trash_section) THEN 'notes' ELSE section_id END,
        state=CASE WHEN state='trash' THEN before_trash ELSE state END
      WHERE id IN (SELECT id FROM retain_object WHERE kind='entry');
    DELETE FROM entry WHERE id IN (SELECT id FROM trash_entry EXCEPT SELECT id FROM retain_object WHERE kind='entry');
    DELETE FROM entry_pin WHERE scope IN (SELECT id FROM trash_section);
    DELETE FROM task WHERE state='trash';
  `);
  const eraseLeaves = database.prepare(`DELETE FROM section WHERE id IN (SELECT id FROM trash_section)
    AND NOT EXISTS(SELECT 1 FROM section child WHERE child.parent_id=section.id)`);
  while (eraseLeaves.run().changes) { /* Structural FK requires removing leaves first. */ }
  database.exec('DROP TABLE retain_object; DROP TABLE trash_entry; DROP TABLE trash_section;');
  retireUnlinked();
}
