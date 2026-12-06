import { additionalIcons } from './section-icons';

export const sectionIcons = [
  ['notes', 'Записи'], ['tasks', 'Календарь'], ['materials', 'Изображение'],
  ['other', 'Папка'], ['archive', 'Коробка'], ['sparkle', 'Звезда'],
  ...Object.entries(additionalIcons).map(([id, [label]]) => [id, label] as const)
] as const;

export type Section = {
  highlighted?: number;
  id: string;
  parent_id: string | null;
  name: string;
  icon: string;
  position: number;
  pinned?: number;
  included_ids?: string;
  visibility?: 'visible' | 'hidden' | 'trash';
  created_at?: number | null;
  activity_at?: number | null;
  note_count?: number;
  topic_count?: number;
};

export type EntryState = 'active' | 'archive' | 'trash';

export type EntrySummary = {
  id: string;
  section_id: string;
  title: string;
  preview: string;
  state: EntryState;
  draft: number;
  pin_scopes?: string;
  version_at?: number;
  linked?: number;
  created_at: number;
  updated_at: number;
};

export const entryTitle = (entry: Pick<EntrySummary, 'title'>) => entry.title.trim() || 'Без заголовка';
export const sectionPath = (section: Pick<Section, 'id'>) => '/' + section.id;
export const entryPath = (id: string) => '/entry/' + id;

export function dateLabel(date: number, withTime = false) {
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}), timeZone: 'Europe/Moscow'
  }).format(date);
}

export function sectionName(section: Section, sections: Section[]) {
  const entries = new Map(sections.map((item) => [item.id, item]));
  const names = [section.name];
  let parent = section.parent_id;
  while (parent && names.length <= sections.length) {
    const next = entries.get(parent);
    if (!next) break;
    names.unshift(next.name);
    parent = next.parent_id;
  }
  return names.join(' / ');
}
