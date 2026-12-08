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
import { feed, memoryIndex, jobReadout } from '../../../lib/server/vector/memory';
import { faultText, providerSettings, usageTotals } from '../../../lib/server/vector/provider';

const tabs = ['new','focus','working','history','profiles','directions','run','settings','diagnostics','memory','job'] as const;
export const load:PageServerLoad = ({url}) => {
  const requested = url.searchParams.get('tab') as typeof tabs[number];
  const tab = tabs.includes(requested) ? requested : 'new';
  const previous = url.searchParams.get('return') as typeof tabs[number];
  const settingsReturn = previous !== 'settings' && tabs.includes(previous) ? previous : 'new';
  const page = pageNumber(url.searchParams.get('p'));
  const config = providerSettings();
  const jobs = (tab==='diagnostics' ? db().prepare(`SELECT id,state,stage,error,created_at,updated_at,automatic,baseline,root_kind
    FROM vector_job ORDER BY created_at DESC LIMIT 20`).all() : []).map((job) => ({
      id:String(job.id),state:String(job.state),stage:String(job.stage),error:faultText[String(job.error)] ?? '',
      created:Number(job.created_at),updated:Number(job.updated_at),automatic:Boolean(job.automatic),singleEligible:job.state==='queued' && !job.automatic && !job.baseline && ['entry','section'].includes(String(job.root_kind)),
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
  const now=Date.now(),day=now-now%86400000;
  const trial=config.controlled ? db().prepare('SELECT started_at FROM vector_control_trial WHERE id=1').get() : undefined;
  const spent=(since:number)=>Number(db().prepare('SELECT coalesce(sum(charged_micro),0) n FROM vector_usage WHERE at>=?').get(since)?.n);
  const controlled=config.controlled ? {started:trial?Number(trial.started_at):null,expired:Boolean(trial && now>=Number(trial.started_at)+30*86400000),dailyRemaining:Math.max(0,20000000-spent(day))/1e6,trialRemaining:Math.max(0,500000000-(trial?spent(Number(trial.started_at)):0))/1e6,entries:Number(db().prepare('SELECT count(*) n FROM vector_control_daily_source WHERE day=?').get(day)?.n)} : null;
  const query=(url.searchParams.get('q')??'').trim().slice(0,180);
  const kind=url.searchParams.get('kind')??'all';
  const jobView=tab==='job'?jobReadout(url.searchParams.get('id')??'',page):null;
  const memory=tab==='memory'?memoryIndex(page,query,kind):{items:[],more:false};
  const latestJob=tab==='new'?db().prepare("SELECT id,updated_at FROM vector_job WHERE state='done' ORDER BY updated_at DESC LIMIT 1").get():undefined;
  return {query,kind,jobView,memory,latestJob:latestJob?{id:String(latestJob.id),at:Number(latestJob.updated_at)}:null,controlled,tab,settingsReturn,page,activityLabel,semantic:embeddingConfig().enabled,embedded,progress:autonomyProgress(),questions:tab==='new'?availableQuestions():[],feed: ['settings','run','diagnostics','memory','job'].includes(tab) ? {items:[],more:false} : feed(tab,page),
    settings:settings(),available:config.configured,models:config.models,usage:usageTotals(),budget:config.budget,
    requestLimit:config.requests,jobs,probe,activity,sources,selectedKind,selectedId};
};
