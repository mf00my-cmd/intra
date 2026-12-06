export type ObjectRef = { kind: 'section' | 'entry' | 'task' | 'material'; id: string };
export type ConnectionRelation = 'semantic' | 'inclusion';
export type KnowledgeItem = ObjectRef & { title: string; href: string };
export type KnowledgeEdge = KnowledgeItem & { relation: ConnectionRelation; direction: 'out' | 'in' };
