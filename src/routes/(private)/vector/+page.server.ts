import type { PageServerLoad } from './$types';
import { db } from '../../../lib/server/db';
import { pageNumber } from '../../../lib/server/library';
import { findVectorSources, readVectorSource, settings, sourceHref } from '../../../lib/server/vector/context';
import type { SourceRef } from '../../../lib/library/vector';
import { retryableJobErrors } from '../../../lib/server/vector/engine';
import { editionActivity } from '../../../lib/server/vector/edition';
import { embeddingConfig } from '../../../lib/server/vector/embeddings';
import { autonomyProgress } from '../../../lib/server/vector/autonomy';
import { availableQuestions } from '../../../lib/server/vector/initiatives';
import { feed } from '../../../lib/server/vector/memory';
import { faultText, providerSettings, usageTotals } from '../../../lib/server/vector/provider';

const tabs = ['new','focus','working','history','profiles','directions','run','settings','diagnostics'] as const;
export const load:PageServerLoad = ({url}) => {
  const requested = url.searchParams.get('tab') as typeof tabs[number];
  const tab = tabs.includes(requested) ? requested : 'new';
  const previous = url.searchParams.get('return') as typeof tabs[number];
  const settingsReturn = previous !== 'settings' && tabs.includes(previous) ? previous : 'new';
  const page = pageNumber(url.searchParams.get('p'));
  const config = providerSettings();
  const jobs = (tab==='diagnostics' ? db().prepare(`SELECT id,state,stage,error,created_at,updated_at,automatic
    FROM vector_job ORDER BY created_at DESC LIMIT 20`).all() : []).map((job) => ({
      id:String(job.id),state:String(job.state),stage:String(job.stage),error:faultText[String(job.error)] ?? '',
      created:Number(job.created_at),updated:Number(job.updated_at),automatic:Boolean(job.automatic),
      sources:db().prepare('SELECT kind,source_id FROM vector_job_source WHERE job_id=? ORDER BY kind,source_id').all(job.id)
        .flatMap((row) => {
          const ref = {kind:row.kind,id:row.source_id} as SourceRef;
          const source = readVectorSource(ref);
          return source ? [{href:sourceHref(ref),title:source.title || 'Без заголовка'}] : [];
        }),
      retry:job.state==='blocked' || job.state==='failed' && retryableJobErrors.includes(String(job.error))
    }));
  const probe = tab==='diagnostics' ? db().prepare('SELECT probe_status status,probe_at at FROM vector_settings WHERE id=1').get() : undefined;
  const activity = db().prepare(`SELECT sum(state='queued') queued,sum(state='running') running,sum(state='blocked') blocked,
    max(CASE WHEN state='done' THEN updated_at END) last FROM vector_job`).get();
  const sources = ['run','settings','diagnostics'].includes(tab) ? findVectorSources('') : [];
  const selectedKind = url.searchParams.get('kind');
  const selectedId = url.searchParams.get('source');
  const {job,research,archive,live,embedded}=editionActivity();
  const preferences=settings();
  const activityLabel = preferences.paused || !preferences.autonomy_at || !config.configured || Number(activity?.blocked ?? 0)>0
    ? 'Обработка приостановлена' : job?.stage==='critique' ? 'Критическая проверка выводов' :
      job?.stage==='extract' && !job.baseline ? 'Анализ новых записей' :
      job?.stage==='analyse' && !job.baseline ? 'Поиск взаимосвязей' : research ? 'Научное исследование' :
      live ? 'Анализ новых записей' : archive || Boolean(job?.baseline) ? 'Изучение архива' : 'Наблюдение активно';
  return {tab,settingsReturn,page,activityLabel,semantic:embeddingConfig().enabled,embedded,progress:autonomyProgress(),questions:tab==='new'?availableQuestions():[],feed: ['settings','run','diagnostics'].includes(tab) ? {items:[],more:false} : feed(tab,page),
    settings:settings(),available:config.configured,models:config.models,usage:usageTotals(),budget:config.budget,
    requestLimit:config.requests,jobs,probe,activity,sources,selectedKind,selectedId};
};
