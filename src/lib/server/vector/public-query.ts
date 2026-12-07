import { z } from 'zod';

// Only these public strings can leave INTRA through autonomous registry searches.
const terms={
 learning:'learning and long-term retention', memory:'human memory and retrieval',
 decisions:'decision making under uncertainty', forecasting:'judgmental forecasting and calibration',
 planning:'project planning and schedule risk', teams:'team coordination and communication',
 habits:'habit formation and behavior change', health:'public health intervention evaluation',
 organizations:'organizational change and adaptation', technology:'technology adoption and reliability',
 economics:'economic decision making and incentives', relationships:'social relationships and conflict resolution',
 language:'language learning and skill transfer', attention:'sustained attention and cognitive workload'
} as const;
const lenses={
 evidence:'systematic review meta-analysis', mechanisms:'mechanisms and alternative explanations',
 counterevidence:'replication contradictory evidence null results', prediction:'early indicators prospective longitudinal study',
 action:'intervention effectiveness controlled trial', measurement:'measurement validity reliability'
} as const;
export const publicIntent=z.object({field:z.enum(Object.keys(terms) as [keyof typeof terms,...(keyof typeof terms)[]]),
  lens:z.enum(Object.keys(lenses) as [keyof typeof lenses,...(keyof typeof lenses)[]])}).strict();
export function buildPublicQuery(candidate:unknown) {
  const intent=publicIntent.safeParse(candidate);
  return intent.success ? terms[intent.data.field]+' '+lenses[intent.data.lens] : undefined;
}
export const publicVocabulary={fields:Object.keys(terms),lenses:Object.keys(lenses)};
export function isBuiltPublicQuery(query:string) {
  return Object.values(terms).some((term)=>Object.values(lenses).some((lens)=>query===term+' '+lens));
}
