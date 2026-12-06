import { db } from './db';
import type { Section } from '../library/model';

type TopicMetrics = { id: string; note_count: number; topic_count: number; activity_at: number | null };

export function withTopicMetrics(sections: Section[]) {
  const values = db().prepare(`WITH RECURSIVE
    children(parent,child) AS (
      SELECT parent_id,id FROM section WHERE parent_id IS NOT NULL AND visibility='visible'
      UNION SELECT source_id,target_id FROM knowledge_connection
        WHERE source_kind='section' AND target_kind='section' AND relation='inclusion'
    ),
    reach(root,id) AS (
      SELECT id,id FROM visible_section
      UNION SELECT r.root,c.child FROM reach r JOIN children c ON c.parent=r.id
    ),
    topic_notes(section_id,entry_id) AS (
      SELECT section_id,id FROM entry
      UNION SELECT source_id,target_id FROM knowledge_connection
        WHERE relation='inclusion' AND source_kind='section' AND target_kind='entry'
      UNION SELECT target_id,source_id FROM knowledge_connection
        WHERE relation='semantic' AND source_kind='entry' AND target_kind='section'
    ),
    unique_notes(root,id) AS (
      SELECT r.root,t.entry_id FROM reach r JOIN topic_notes t ON t.section_id=r.id
      GROUP BY r.root,t.entry_id
    ),
    note_metrics AS (
      SELECT n.root,count(*) note_count,max(e.updated_at) activity_at
      FROM unique_notes n JOIN entry e ON e.id=n.id WHERE e.state='active' AND e.id IN (SELECT id FROM visible_entry) GROUP BY n.root
    )
    SELECT r.root id,count(*)-1 topic_count,coalesce(m.note_count,0) note_count,m.activity_at
    FROM reach r LEFT JOIN note_metrics m ON m.root=r.root GROUP BY r.root`).all() as TopicMetrics[];
  const byId = new Map(values.map(({ id, ...metrics }) => [id, metrics]));
  return sections.map((section) => ({ ...section, ...byId.get(section.id) }));
}
