import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { db } from '../db';
import { transaction } from '../../../../scripts/database.mjs';

export const roles = ['extract','analyse','critique','research'] as const;
export type Role = typeof roles[number] | 'probe' | 'embedding';
export type Usage = { input:number; output:number };
export type Effort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
export type ProviderRequest = { system:string; data:unknown; role:Role; model:string; maxOutput:number; signal?:AbortSignal; recovery?:boolean };
export interface AiProvider { complete(request:ProviderRequest):Promise<{content:unknown;usage?:Usage;issue?:'truncated'|'response'}> }
export class VectorFault extends Error {
  constructor(public code:string,public retryable=false,public delay=0,
    public budget?:{limitMicro:number;chargedMicro:number;requiredMicro:number;requestLimit:number;requests:number}) { super(code); }
}
export const faultText:Record<string,string> = {
  budget:'Достигнут финансовый лимит или квота обработки. Контрольные точки сохранены.',
  configuration:'Проверьте параметры провайдера и тарифы.',
  network:'Провайдер недоступен.',
  timeout:'Провайдер не ответил вовремя.',
  rate:'Провайдер ограничил частоту запросов.',
  provider:'Провайдер отклонил запрос.',
  truncated:'Ответ достиг лимита выходных токенов.',
  evidence:'Ответ не содержит проверяемых цитат из переданных источников.',
  storage:'Не удалось сохранить результат в базе Вектора.',
  internal:'Внутренний сбой задания Вектора.',
  response:'Провайдер вернул некорректный результат.',
  context:'Контекст или разрешения изменились. Подтвердите новый запуск.',
  cancelled:'Задание отменено.', expired:'Задание прервано слишком много раз.'
};
function numberEnv(name:string,fallback:number,min:number,max:number,integer=true) {
  const submitted = process.env[name];
  if (!submitted?.trim()) return fallback;
  const value = Number(submitted);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) return fallback;
  return value;
}
const permittedModel = (value:string|undefined) => Boolean(value && /^[a-zA-Z0-9._:/-]{1,120}$/.test(value));
const yandexHost = 'ai.api.cloud.yandex.net';
const yandexFolder = (model:string) => /^gpt:\/\/([a-z0-9-]+)\//i.exec(model)?.[1];
const effort = z.enum(['none','minimal','low','medium','high','xhigh']);
const effortOrder:Effort[] = ['none','minimal','low','medium','high','xhigh'];
// Глубина одна на конвейер и задаётся владельцем. Этапы её не переопределяют:
// иначе стоимость и качество менялись бы от этапа к этапу без явного решения.
// Повтор после ошибки формата — исправление структуры, а не новое рассуждение.
export function effectiveEffort(config:{reasoningEffort?:Effort},recovery=false):Effort|undefined {
  const chosen = config.reasoningEffort;
  if (!chosen) return undefined;
  if (!recovery || chosen==='none') return chosen;
  return effortOrder.indexOf(chosen)<=effortOrder.indexOf('low') ? chosen : 'low';
}

export function providerSettings() {
  const endpoint = process.env.INTRA_VECTOR_ENDPOINT?.trim();
  let key = process.env.INTRA_VECTOR_KEY?.trim();
  if (!key && process.env.INTRA_VECTOR_KEY_FILE) {
    try { key = readFileSync(process.env.INTRA_VECTOR_KEY_FILE,'utf8').trim(); }
    catch { /* Missing key leaves the provider disabled. */ }
  }
  const base = process.env.INTRA_VECTOR_MODEL?.trim() ?? '';
  const models:Record<Role,string> = {
    extract:process.env.INTRA_VECTOR_MODEL_EXTRACT?.trim() || base,analyse:process.env.INTRA_VECTOR_MODEL_ANALYSE?.trim() || base,
    critique:process.env.INTRA_VECTOR_MODEL_CRITIQUE?.trim() || base,research:process.env.INTRA_VECTOR_MODEL_RESEARCH?.trim() || process.env.INTRA_VECTOR_MODEL_ANALYSE?.trim() || base,probe:base,embedding:base
  };
  let target:URL|undefined;
  try {
    const url = new URL(endpoint ?? '');
    if (url.protocol==='https:' && !url.username && !url.password && !url.hash && !url.search)
      target = url;
  } catch { /* Missing configuration is shown in diagnostics. */ }
  const yandex = target?.hostname === yandexHost;
  const reasoning = process.env.INTRA_VECTOR_REASONING_EFFORT?.trim();
  const reasoningEffort = reasoning ? effort.safeParse(reasoning).data : undefined;
  const inputPrice = numberEnv('INTRA_VECTOR_INPUT_RUB_PER_MILLION',-1,0,1000000,false);
  const outputPrice = numberEnv('INTRA_VECTOR_OUTPUT_RUB_PER_MILLION',-1,0,1000000,false);
  const budget = numberEnv('INTRA_VECTOR_MONTHLY_RUB',0,0,2000,false);
  const requests = numberEnv('INTRA_VECTOR_MONTHLY_REQUESTS',100000,1,100000);
  const controlled = process.env.INTRA_VECTOR_CONTROLLED === '1';
  const priced = inputPrice>=0 && outputPrice>=0;
  const configured = Boolean(target && key && Object.values(models).every(permittedModel) && priced && (!reasoning || reasoningEffort) &&
    (!yandex || Object.values(models).every(yandexFolder)) &&
    (budget>0 || inputPrice===0 && outputPrice===0));
  return {configured,target,key,models,yandex,reasoningEffort,priced,budget,requests,inputPrice,outputPrice,controlled,
    inputBytes:numberEnv('INTRA_VECTOR_INPUT_BYTES',12000,4096,24000),
    output:numberEnv('INTRA_VECTOR_OUTPUT_TOKENS',1600,256,3000),
    timeout:numberEnv('INTRA_VECTOR_TIMEOUT_MS',yandex ? 120000 : 20000,1000,180000)};
}
type Configuration = ReturnType<typeof providerSettings>;

const response = z.object({
  choices:z.array(z.object({finish_reason:z.string().nullish(),message:z.object({content:z.string().max(80000).nullish()})})).min(1),
  usage:z.object({prompt_tokens:z.number().int().nonnegative().max(10000000),completion_tokens:z.number().int().nonnegative().max(10000000)}).optional()
});
export async function readBounded(response:Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new VectorFault('response');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes>180000) throw new VectorFault('response');
      body += decoder.decode(result.value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  } catch (reason) {
    await reader.cancel().catch(() => undefined);
    throw reason;
  }
}
export function compatibleProvider(config:Configuration):AiProvider {
  return {async complete(request) {
    if (!config.configured || !config.target) throw new VectorFault('configuration');
    const timeout = AbortSignal.timeout(config.timeout);
    const signal = request.signal ? AbortSignal.any([request.signal,timeout]) : timeout;
    try {
      const headers = new Headers({'Content-Type':'application/json',Authorization:'Bearer ' + config.key});
      if (config.yandex) {
        const folder = yandexFolder(request.model);
        if (!folder) throw new VectorFault('configuration');
        headers.set('Authorization','Api-Key ' + config.key);
        headers.set('OpenAI-Project',folder);
        headers.set('x-data-logging-enabled','false');
      }
      // Глубина одна: выбор владельца, без переопределения этапом.
      const effort = effectiveEffort(config,Boolean(request.recovery));
      const generation = config.yandex || effort
        ? {max_completion_tokens:request.maxOutput,...(effort ? {reasoning_effort:effort} : {})}
        : {temperature:0,max_tokens:request.maxOutput};
      const result = await fetch(config.target,{method:'POST',redirect:'error',signal,headers,
        body:JSON.stringify({model:request.model,...generation,
        response_format:{type:'json_object'},messages:[
          {role:'system',content:request.system},{role:'user',content:JSON.stringify(request.data)}
        ]})});
      if (!result.ok) {
        const numeric = Number(result.headers.get('retry-after'));
        const retryAfter = Number.isFinite(numeric) ? numeric : 0;
        await result.body?.cancel();
        if (result.status===429) throw new VectorFault('rate',true,Math.max(500,retryAfter*1000));
        if (result.status>=500) throw new VectorFault('provider',true,500);
        throw new VectorFault('provider');
      }
      const parsed = response.safeParse(await readBounded(result).catch((reason) => {
        if (signal.aborted) throw reason;
        throw new VectorFault('response');
      }));
      if (!parsed.success) throw new VectorFault('response');
      let content:unknown;
      try {
        const raw = parsed.data.choices[0].message.content?.trim() ?? '';
        const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(raw);
        content = JSON.parse(fenced?.[1] ?? raw);
      } catch { content = undefined; }
      const usage = parsed.data.usage;
      return {content,usage:usage && {input:usage.prompt_tokens,output:usage.completion_tokens},...(parsed.data.choices[0].finish_reason==='length' ? {issue:'truncated' as const}
        : content===undefined ? {issue:'response' as const} : {})};
    } catch (reason) {
      if (request.signal?.aborted) throw new VectorFault('cancelled');
      if (timeout.aborted) throw new VectorFault('timeout',true,500);
      if (reason instanceof VectorFault) throw reason;
      throw new VectorFault('network',true,500);
    }
  }};
}

export function usageTotals(now=Date.now()) {
  const date = new Date(now);
  const since = Date.UTC(date.getUTCFullYear(),date.getUTCMonth());
  return db().prepare(`SELECT count(*) requests,coalesce(sum(input_tokens),0) input_tokens,coalesce(sum(output_tokens),0) output_tokens,
    coalesce(sum(charged_micro),0) charged_micro,
    coalesce(sum(CASE WHEN status='accepted' THEN charged_micro ELSE 0 END),0) estimated_micro,
    coalesce(sum(CASE WHEN status='reserved' AND at>=? THEN charged_micro ELSE 0 END),0) reserved_micro,
    coalesce(sum(CASE WHEN status!='accepted' AND (status!='reserved' OR at<?) THEN charged_micro ELSE 0 END),0) uncertain_micro
    FROM vector_usage WHERE at>=?`).get(now-30*60000,now-30*60000,since) as {requests:number;input_tokens:number;output_tokens:number;charged_micro:number;estimated_micro:number;reserved_micro:number;uncertain_micro:number};
}
const charge = (config:Configuration,input:number,output:number) => Math.ceil(input*config.inputPrice+output*config.outputPrice);
function reserve(config:Configuration,request:ProviderRequest,job:string|null) {
  const bytes = Buffer.byteLength(request.system)+Buffer.byteLength(JSON.stringify(request.data));
  if (bytes>config.inputBytes) throw new VectorFault('context');
  // UTF-8 bytes plus framing headroom bound normal input tokenisation without a provider tokenizer.
  const maximum = charge(config,bytes+1024,request.maxOutput);
  return transaction(db(),() => {
    const usage = usageTotals();
    if (config.controlled) {
      const now=Date.now(), date=new Date(now);
      const day=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
      const database=db();
      const trial=database.prepare('SELECT started_at FROM vector_control_trial WHERE id=1').get();
      if (!trial || now<Number(trial.started_at) || now>=Number(trial.started_at)+30*86400000) throw new VectorFault('budget');
      const total=(from:number)=>Number(database.prepare('SELECT coalesce(sum(charged_micro),0) n FROM vector_usage WHERE at>=?').get(from)?.n);
      if (total(day)+maximum>20000000 || total(Number(trial.started_at))+maximum>500000000) throw new VectorFault('budget');
      // Controlled phase admits only analysis jobs; no unrelated paid probe/research/embedding.
      if (!job || !['extract','analyse','critique'].includes(request.role)) throw new VectorFault('budget');
      const root=database.prepare('SELECT root_kind,root_id FROM vector_job WHERE id=?').get(job);
      if (!root || !['entry','section'].includes(String(root.root_kind))) throw new VectorFault('budget');
      const ids=database.prepare("SELECT DISTINCT source_id FROM vector_job_source WHERE job_id=? AND kind='entry'").all(job).map(r=>String(r.source_id));
      if(root.root_kind==='entry') ids.push(String(root.root_id));
      if(!ids.length) throw new VectorFault('context');
      const admitted=database.prepare('SELECT source_id FROM vector_control_daily_source WHERE day=?').all(day).map(r=>String(r.source_id));
      if (new Set([...admitted,...ids]).size>3) throw new VectorFault('budget');
      for (const id of new Set(ids)) database.prepare('INSERT OR IGNORE INTO vector_control_daily_source(day,source_id) VALUES(?,?)').run(day,id);
    }
    const limitMicro = Math.floor(config.budget*1000000);
    if (usage.requests>=config.requests || usage.charged_micro+maximum>limitMicro) {
      throw new VectorFault('budget',false,0,{limitMicro,chargedMicro:usage.charged_micro,
        requiredMicro:maximum,requestLimit:config.requests,requests:usage.requests});
    }
    return db().prepare(`INSERT INTO vector_usage(at,job_id,role,model,status,charged_micro) VALUES(?,?,?,?,'reserved',?)`)
      .run(Date.now(),job,request.role,request.model,maximum).lastInsertRowid;
  });
}
export async function meteredCall(config:Configuration,provider:AiProvider,request:ProviderRequest,job:string|null,check:()=>void) {
  if (!config.configured) throw new VectorFault('configuration');
  for (let attempt=0;;attempt++) {
    check();
    const id = reserve(config,request,job);
    let response:Awaited<ReturnType<AiProvider['complete']>>;
    try {
      response = await provider.complete(request);
    } catch (reason) {
      const error = reason instanceof VectorFault ? reason : new VectorFault('network');
      db().prepare('UPDATE vector_usage SET status=? WHERE id=?').run(error.code,id);
      // A transport failure may still be billed. Keep the reservation.
      if (config.controlled || attempt || !error.retryable || error.delay>5000) throw error;
      await new Promise((resolve) => setTimeout(resolve,Math.max(200,error.delay)));
      continue;
    }
    const usage = response.usage;
    if (usage) db().prepare("UPDATE vector_usage SET input_tokens=?,output_tokens=?,charged_micro=?,status='accepted' WHERE id=?")
      .run(usage.input,usage.output,charge(config,usage.input,usage.output),id);
    else db().prepare("UPDATE vector_usage SET status='unmetered' WHERE id=?").run(id);
    check();
    if(response.issue) throw new VectorFault(response.issue);
    return response.content;
  }
}
