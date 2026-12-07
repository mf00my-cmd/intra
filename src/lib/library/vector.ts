export const sourceKinds = ['entry','section','task','material','vector'] as const;
export type SourceRef = { kind: typeof sourceKinds[number]; id: string };
export const privacyModes = ['closed','masked','selected','full'] as const;
export type PrivacyMode = typeof privacyModes[number];
export const analyticKinds = ['observation','claim','hypothesis','contradiction','conclusion','forecast','pattern','change','risk','opportunity','connection','event'] as const;
export const vectorKinds = [...analyticKinds,'profile','direction'] as const;
export const origins = ['direct','reported','opinion','interpretation','emotion','inference'] as const;
export const feedbackActions = ['focus','working','later','accounted','irrelevant','disagree'] as const;
export const kindLabels: Record<typeof vectorKinds[number],string> = {
  observation:'Наблюдение',claim:'Утверждение',hypothesis:'Гипотеза',contradiction:'Противоречие',
  conclusion:'Вывод',forecast:'Условный прогноз',pattern:'Закономерность',change:'Динамика',risk:'Риск',
  opportunity:'Возможность',connection:'Связь',event:'Значимое событие',profile:'Профиль',direction:'Ориентир'
};
export const originLabels: Record<typeof origins[number],string> = {
  direct:'Непосредственное наблюдение',reported:'Со слов других',opinion:'Мнение',
  interpretation:'Интерпретация',emotion:'Эмоциональная оценка',inference:'Вывод ИИ'
};
export const feedbackLabels: Record<typeof feedbackActions[number],string> = {
  focus:'В фокус',working:'В работу',later:'Вернуться позже',accounted:'Учтено',irrelevant:'Неважно',disagree:'Не согласен'
};
export const privacyLabels: Record<PrivacyMode,string> = {
  closed:'Закрыто для внешнего ИИ',selected:'Только выбранный фрагмент',masked:'Только метаданные без текста',full:'Разрешённый текст'
};
