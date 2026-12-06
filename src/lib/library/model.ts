export const sectionIcons = [
  ['notes', 'Записи'], ['tasks', 'Календарь'], ['materials', 'Изображение'],
  ['other', 'Папка'], ['archive', 'Коробка'], ['sparkle', 'Звезда']
] as const;

export const descriptions: Record<string, string> = {
  notes: 'Мысли, статьи и знания',
  tasks: 'Календарь и планы',
  materials: 'Ссылки, фото и видео',
  other: 'Для всего остального',
  archive: 'Записи и материалы в архиве'
};

export type Section = {
  id: string;
  parent_id: string | null;
  name: string;
  icon: string;
  position: number;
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
