import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '../../../lib/server/db';
import { objectRef, LibraryError } from '../../../lib/server/library';
import { ConnectionError } from '../../../lib/server/connections';
import { KnowledgeError } from '../../../lib/server/knowledge-objects';
import { analysisSpec, configuredPolicy, findVectorSources, settings, setPolicy, sourceRef, validMode, readVectorSource } from '../../../lib/server/vector/context';
import { enqueue, previewJob, resumeJob, stopJob, processVectorJob } from '../../../lib/server/vector/engine';
import { compatibleProvider, faultText, meteredCall, providerSettings, VectorFault } from '../../../lib/server/vector/provider';
import { changeMemoryState, promoteMemory, reorganiseProfile, saveOwnerItem } from '../../../lib/server/vector/memory';
import { respondToQuestion } from '../../../lib/server/vector/initiatives';
import { controlResearch,importResearch,queueResearch,setResearchTopic,updateScience } from '../../../lib/server/vector/research';
import { exportContext } from '../../../lib/server/vector/exchange';
import { recordQuality,verdicts } from '../../../lib/server/vector/quality';
import { addReaderComment,deepenSource } from '../../../lib/server/vector/edition';
import { feedbackActions } from '../../../lib/library/vector';
import type { RequestHandler } from './$types';

const id = z.uuid();
const title = z.string().trim().min(1).max(120);
const command = z.discriminatedUnion('action',[
  z.object({action:z.literal('research'),query:z.string().trim().min(5).max(160),item:id.nullable(),document:id.nullable().optional(),public:z.literal(true)}),
  z.object({action:z.literal('researchTopic'),query:z.string().trim().min(5).max(160),add:z.boolean(),public:z.literal(true)}),
  z.object({action:z.literal('researchControl'),id,retry:z.boolean()}),
  z.object({action:z.literal('researchImport'),query:z.string().trim().min(5).max(160),text:z.string().trim().min(1).max(9500),provenance:z.string().trim().min(2).max(180),item:id.nullable()}),
  z.object({action:z.literal('scienceSave'),id:z.string().regex(/^[a-f0-9]{64}$/),status:z.enum(['new','saved','reading','read']),notes:z.string().max(4000),material:id.nullable(),save:z.boolean()}),
  z.object({action:z.literal('exportContext'),ref:z.object({kind:z.enum(['entry','section','task','material','vector','research']),id:z.string().min(1).max(64)}),redacted:z.boolean()}),
  z.object({action:z.literal('quality'),id,version:z.number().int().positive(),verdict:z.enum(verdicts)}),
  z.object({action:z.literal('comment'),id,text:z.string().trim().min(1).max(6000)}),
  z.object({action:z.literal('deepen'),id}),
  z.object({action:z.literal('settings'),external:z.boolean(),automatic:z.boolean(),paused:z.boolean()}),
  z.object({action:z.literal('autonomy'),enabled:z.boolean(),paused:z.boolean(),push:z.boolean()}),
  z.object({action:z.literal('question'),id,value:z.enum(['answer','later','dismiss']),answer:z.string().trim().max(8000).optional()}),
  z.object({action:z.literal('policy'),source:sourceRef,mode:validMode.nullable()}),
  z.object({action:z.literal('preview'),spec:analysisSpec}),
  z.object({action:z.literal('enqueue'),spec:analysisSpec,digest:z.string().regex(/^[a-f0-9]{64}$/)}),
  z.object({action:z.literal('single'),id,confirm:z.literal(true)}),
  z.object({action:z.literal('startTrial'),confirm:z.literal(true)}),
  z.object({action:z.literal('cancel'),id}),
  z.object({action:z.literal('resume'),id}),
  z.object({action:z.literal('probe')}),
  z.object({action:z.literal('feedback'),id,value:z.enum(feedbackActions),due:z.number().int().optional()}),
  z.object({action:z.literal('save'),id:id.optional(),kind:z.enum(['profile','direction']),title,
    summary:z.string().trim().max(8000),profileType:z.string().trim().max(80).optional()}),
  z.object({action:z.literal('merge'),source:id,target:id,confirm:z.literal(true)}),
  z.object({action:z.literal('split'),source:id,title,transfer:z.array(objectRef).min(1).max(100),confirm:z.literal(true)}),
  z.object({action:z.literal('promote'),id,destination:z.enum(['entry','task','material','direction']),confirm:z.literal(true)})
]);
export const GET:RequestHandler = ({url}) => {
  const ref = sourceRef.safeParse({kind:url.searchParams.get('kind'),id:url.searchParams.get('id')});
  if (ref.success) {
    const source = readVectorSource(ref.data);
    if (!source) return json({message:'Источник не найден.'},{status:404});
    return json({mode:configuredPolicy(ref.data) ?? null,effective:source.mode,title:source.title,text:source.text.slice(0,4000)});
  }
  return json({sources:findVectorSources((url.searchParams.get('q') ?? '').trim().slice(0,180))});
};

async function body(request:Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new KnowledgeError(400,'Пустой запрос.');
  const decoder = new TextDecoder();
  let total = 0;
  let input = '';
  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    total += result.value.byteLength;
    if (total>16384) {
      await reader.cancel();
      throw new KnowledgeError(413,'Запрос слишком большой.');
    }
    input += decoder.decode(result.value,{stream:true});
  }
  try { return JSON.parse(input+decoder.decode()) as unknown; }
  catch { throw new KnowledgeError(422,'Проверьте параметры запроса.'); }
}
export const POST:RequestHandler = async ({request,url}) => {
  if (request.headers.get('origin')!==url.origin) return json({message:'Запрос отклонён.'},{status:403});
  if (request.headers.get('content-type')?.split(';')[0]!=='application/json') return json({message:'Неверный формат.'},{status:415});
  try {
    const parsed = command.safeParse(await body(request));
    if (!parsed.success) throw new KnowledgeError(422,'Проверьте параметры Вектора.');
    const data = parsed.data;
    switch (data.action) {
      case 'research': return json(queueResearch(data.query,data.item,'owner',data.document));
      case 'researchTopic': return json(setResearchTopic(data.query,data.add));
      case 'researchControl': return json(controlResearch(data.id,data.retry));
      case 'researchImport': return json(importResearch(data.query,data.text,data.provenance,data.item));
      case 'scienceSave': return json(updateScience(data.id,data.status,data.notes,data.material,data.save));
      case 'exportContext': return json(exportContext(data.ref,data.redacted));
      case 'quality':return json(recordQuality(data.id,data.version,data.verdict));
      case 'comment':return json(addReaderComment(data.id,data.text));
      case 'deepen': {
        if (!settings().autonomy_at) throw new KnowledgeError(409,'Разрешите обработку в настройках Вектора.');
        const root=deepenSource(data.id);
        if (db().prepare("SELECT id FROM vector_job WHERE root_kind=? AND root_id=? AND state IN ('queued','running') AND question LIKE 'Углубление:%'").get(root.kind,root.id))
          return json({queued:true});
        return json(enqueue({root,question:'Углубление: '+data.id+'. Пересмотри материал, найди новые основания, альтернативы и научный ракурс.',selected:[]},'',true,false,true));
      }
      case 'startTrial': {
        if (!providerSettings().controlled || !settings().paused || !settings().external) throw new KnowledgeError(409,'Требуется контролируемый режим и пауза.');
        db().prepare('INSERT OR IGNORE INTO vector_control_trial(id,started_at) VALUES(1,?)').run(Date.now());
        return json(db().prepare('SELECT started_at FROM vector_control_trial WHERE id=1').get());
      }
      case 'single': {
        if (!providerSettings().controlled || !settings().paused || !settings().external || !db().prepare('SELECT 1 FROM vector_control_trial WHERE id=1').get()) throw new KnowledgeError(409,'Требуется начатый испытательный период и пауза.');
        const row=db().prepare("SELECT id FROM vector_job WHERE id=? AND root_kind IN ('entry','section') AND automatic=0 AND baseline=0 AND state='queued'").get(data.id);
        if (!row) throw new KnowledgeError(409,'Выберите одно ручное задание в очереди.');
        await processVectorJob(undefined,Date.now(),undefined,data.id);
        return json(db().prepare('SELECT id,state,stage,error FROM vector_job WHERE id=?').get(data.id));
      }
      case 'settings':
        if (providerSettings().controlled && !data.paused) throw new KnowledgeError(409,'В контролируемом режиме глобальная пауза обязательна.');
        db().prepare('UPDATE vector_settings SET external=?,automatic=?,paused=?,autonomy_at=CASE WHEN ? THEN autonomy_at ELSE NULL END WHERE id=1')
          .run(Number(data.external),Number(data.external && data.automatic),Number(data.paused),Number(data.external));
        return json(settings());
      case 'autonomy': {
        if (providerSettings().controlled && !data.paused) throw new KnowledgeError(409,'В контролируемом режиме глобальная пауза обязательна.');
        const wasAutonomous = settings().autonomy_at;
        db().prepare(`UPDATE vector_settings SET external=?,automatic=?,paused=?,vector_push=?,
          autonomy_at=CASE WHEN ? THEN coalesce(autonomy_at,?) ELSE NULL END WHERE id=1`)
          .run(Number(data.enabled),Number(data.enabled),Number(data.paused),Number(data.push),Number(data.enabled),Date.now());
        if (data.enabled && !wasAutonomous) db().prepare('UPDATE vector_scan SET baseline_cursor=0,baseline_done=0 WHERE id=1').run();
        return json(settings());
      }
      case 'question': return json(respondToQuestion(data.id,data.value,data.answer));
      case 'policy': setPolicy(data.source,data.mode); return json({});
      case 'preview': return json(previewJob(data.spec));
      case 'enqueue': return json(enqueue(data.spec,data.digest),{status:201});
      case 'cancel': stopJob(data.id); return json({});
      case 'resume': resumeJob(data.id); return json({});
      case 'feedback': return json(changeMemoryState(data.id,data.value,data.due));
      case 'save': return json(saveOwnerItem(data));
      case 'merge': case 'split': return json(reorganiseProfile(data));
      case 'promote': return json(promoteMemory(data.id,data.destination,url.origin));
      case 'probe': {
        const config = providerSettings();
        try {
          const result = await meteredCall(config,compatibleProvider(config),{role:'probe',model:config.models.probe,maxOutput:config.yandex || config.reasoningEffort ? config.output : 32,
            system:'Connection check. Return JSON {"ok":true}.',data:{}},null,()=>undefined);
          if (!z.object({ok:z.literal(true)}).safeParse(result).success) throw new VectorFault('response');
          db().prepare("UPDATE vector_settings SET probe_status='ok',probe_at=? WHERE id=1").run(Date.now());
          return json({ok:true});
        } catch (reason) {
          db().prepare('UPDATE vector_settings SET probe_status=?,probe_at=? WHERE id=1')
            .run(reason instanceof VectorFault ? reason.code : 'provider',Date.now());
          throw reason;
        }
      }
    }
  } catch (reason) {
    if (reason instanceof KnowledgeError || reason instanceof LibraryError || reason instanceof ConnectionError)
      return json({message:reason.message},{status:reason.status});
    if (reason instanceof VectorFault) return json({message:faultText[reason.code] ?? faultText.provider},{status:409});
    return json({message:'Действие не выполнено.'},{status:500});
  }
};
