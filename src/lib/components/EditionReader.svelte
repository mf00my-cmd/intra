<script lang="ts">
  import {goto,invalidateAll} from '$app/navigation';
  import type {PageData} from '../../routes/(private)/vector/item/[id]/$types';
  import {vectorAction} from '../library/vector-client';
  import {kindLabels,originLabels} from '../library/vector';
  import ContextExchange from './ContextExchange.svelte';
  let {data}:{data:PageData}=$props();
  let feedback=$state(''), editing=$state(false), busy=$state(false), notice=$state(''), error=$state('');
  let detailsSheet=$state<HTMLDialogElement>();
  let hasDetails=$derived(Boolean(data.payload.sections?.length || data.payload.grounds || data.payload.alternatives || data.payload.limitations || data.payload.verification || data.payload.horizon || data.payload.conditions || data.payload.scenarios?.length || data.payload.significance || data.payload.revisionReason || data.evidence.length || data.versions.length>1 || data.assessments.length || data.comments.length));
  const basis:Record<string,string>={observation:'Наблюдение',interpretation:'Интерпретация',inference:'Гипотеза Вектора',forecast:'Прогноз',science:'Научное основание'};
  const paragraphs=(text:string|undefined)=>(text??'').split(/\n\s*\n/).map((value)=>value.trim()).filter(Boolean);
  async function act(command:Record<string,unknown>,success:string,close=false) {
    if(busy)return;
    busy=true;error='';
    try {
      await vectorAction({id:data.item.id,...command});
      if(close) await goto('/vector',{invalidateAll:true});
      else {notice=success;if(command.action==='comment'){feedback='';editing=false;} await invalidateAll();}
    } catch (reason) {error=(reason as Error).message;}
    finally {busy=false;}
  }
</script>
<article class="edition-reader">
  <header>
    <p class="task-meta">{kindLabels[data.item.kind]} · {new Date(data.versions.find(({id})=>id===data.selected)?.at ?? data.item.updated_at).toLocaleDateString('ru')}
      {#if data.payload.importance==='critical'} · Критическая важность{:else if data.payload.importance==='elevated'} · Повышенная важность{/if}</p>
    <h1>{data.payload.title ?? data.item.title}</h1>
    {#if data.item.kind==='profile' && data.payload.aliases?.length}<p class="task-meta">В записях · {data.payload.aliases.join(', ')}</p>{/if}

    {#if !data.item.edition && data.item.kind!=='profile'}<p class="task-meta">{data.item.publication?'Не в актуальной редакции':'Внутренняя память'}</p>{/if}
  </header>
  {#if data.unavailable || data.scrubbed}
    <p>Первичные источники недоступны.</p>
  {:else}
    {#if data.payload.hypothesisStatus==='unconfirmed'}<p class="task-meta">Гипотеза не подтверждена</p>{/if}
    {#if data.payload.truncated}<p class="task-meta">Анализ использовал неполный контекст.</p>{/if}
    {#if data.changed || data.item.review}<p class="task-meta">Источники изменились. Требуется сверка.</p>{/if}
    {#if data.payload.origin}<p class="task-meta">{originLabels[data.payload.origin]}</p>{/if}

    {#each paragraphs(data.item.kind==='profile' ? data.payload.summary : data.payload.narrative || data.payload.summary) as paragraph}
      {#if paragraph.toLocaleLowerCase('ru')!==data.item.title.toLocaleLowerCase('ru')}<p>{paragraph}</p>{/if}
    {/each}
    {#if hasDetails}<button class="reader-detail-trigger" type="button" onclick={()=>detailsSheet?.showModal()}>Подробности</button>{/if}
    <dialog class="context-sheet reader-details" aria-label="Подробности" bind:this={detailsSheet}>
      <header><h2>Подробности</h2><button type="button" class="quiet" onclick={()=>detailsSheet?.close()}>Закрыть</button></header>
    {#each data.payload.sections ?? [] as section}
      <section><small>{basis[section.basis]}</small><h2>{section.heading}</h2>
        {#each paragraphs(section.text) as paragraph}<p>{paragraph}</p>{/each}
      </section>
    {/each}
    {#each [['Основания',data.payload.grounds],['Альтернативные объяснения',data.payload.alternatives],['Ограничения',data.payload.limitations],['Как проверить',data.payload.verification],['Временное окно',data.payload.horizon],['Условия прогноза',data.payload.conditions]] as [label,text]}
      {#if text}<details class="vector-disclosure"><summary>{label}</summary><p>{text}</p></details>{/if}
    {/each}
    {#if data.payload.scenarios?.length}<section><h2>Сценарии развития</h2>
      {#each data.payload.scenarios as scenario}<p>{scenario.path}</p><p class="task-meta">{scenario.signal} · {scenario.window}</p>{/each}
    </section>{/if}
    {#if data.payload.significance}<section><h2>Практическое значение</h2><p>{data.payload.significance}</p></section>{/if}
    {#if data.payload.revisionReason}<p class="task-meta">Что изменилось · {data.payload.revisionReason}</p>{/if}
    {#if data.evidence.length}<details id="primary" class="reader-disclosure"><summary>Свидетельства · {data.evidence.length}</summary>
      {#each (data.item.kind==='profile' ? [...data.evidence].sort((a,b)=>(a.when ?? 0)-(b.when ?? 0)) : data.evidence) as source}
        <small>{source.role==='against'?'Противоречащее сведение':source.role==='support'?'Подтверждающее сведение':'Основание'}{source.when?' · '+new Date(source.when).toLocaleDateString('ru'):''}</small>
        {#if source.href}<a href={source.href}>{source.title}</a>{/if}
        {#if source.quote}<blockquote>{source.quote}</blockquote>{/if}
      {/each}
    </details>{/if}
    {#if data.versions.length>1}<details id="versions" class="reader-disclosure"><summary>История версий · {data.versions.length}</summary>
      {#each data.versions as version}
        {#if !version.scrubbed}<a class="quiet" aria-current={version.id===data.selected?'page':undefined} href={'?version='+version.id}>{new Date(version.at).toLocaleString('ru')}</a>{/if}
      {/each}
    </details>{/if}
    {#if data.assessments.length}<section><h2>Сверка с событиями</h2>
      {#each data.assessments as assessment}
        <a href={'/vector/item/'+assessment.item_id+'?version='+assessment.version_id}>
          {assessment.outcome==='supported' ? 'Подтверждён' : assessment.outcome==='refuted' ? 'Опровергнут' : 'Смешанный результат'}
        </a>
      {/each}
    </section>{/if}
    {#each data.comments as comment}<p class="task-meta">Интерпретация владельца · {comment.body}</p>{/each}
    </dialog>
    <a class="reader-research" href={'/vector/research?item='+data.item.id}>Изучить вопрос</a>
    <nav class="library-utilities edition-actions" aria-label="Действия с материалом">
      {#if data.item.kind!=='profile'}<button class="quiet" disabled={busy} onclick={()=>act({action:'deepen'},'Вектор продолжит исследование.')}>Углубить</button>{/if}
      <button class="quiet reader-feedback" aria-pressed={data.ratings.includes('useful')} disabled={busy || data.ratings.includes('useful')} onclick={()=>act({action:'quality',version:data.selected,verdict:'useful'},'Оценка полезности сохранена.')}>Полезно</button>
      <button class="quiet reader-feedback" aria-pressed={data.ratings.includes('incorrect')} disabled={busy || data.ratings.includes('incorrect')} onclick={()=>act({action:'quality',version:data.selected,verdict:'incorrect'},'Оценка точности сохранена.')}>Ошибка</button>
      <button class="quiet" disabled={busy} onclick={()=>editing=!editing}>Обратная связь</button>
      {#if data.item.kind!=='profile'}<button class="quiet" disabled={busy || data.item.state==='accounted'} onclick={()=>act({action:'feedback',value:'accounted'},'',true)}>Учтено</button>{/if}
    </nav>
    {#if editing}<form class="stack-form" onsubmit={(event)=>{event.preventDefault();void act({action:'comment',text:feedback},'Интерпретация сохранена.');}}>
      <label>Ваша интерпретация<textarea bind:value={feedback} rows="4" maxlength="6000" required></textarea></label>
      <button class="quiet" disabled={busy}>Сохранить</button>
    </form>{/if}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <ContextExchange kind="vector" id={data.item.id} />
  {/if}
</article>
<style>
.edition-reader{max-width:44rem;margin:auto;overflow-wrap:anywhere}.edition-reader h1{line-height:1.2;font-size:clamp(1.65rem,6.2vw,2.4rem);font-weight:680;letter-spacing:-.025em;margin-block:12px 20px}
.edition-reader section{margin-block:1.55rem}.edition-reader p,.edition-reader blockquote{line-height:1.63;white-space:pre-wrap}
.edition-reader small{color:#aaa}.edition-subject{font-weight:680}.edition-actions{margin-top:1.5rem}

.edition-reader .reader-disclosure,.edition-reader :global(.vector-disclosure){border:0;border-top:1px solid #252525;margin-block:12px;padding:4px 0}
.reader-disclosure summary,.edition-reader :global(.vector-disclosure summary){cursor:pointer;min-height:48px;align-content:center;font-weight:600}
.reader-disclosure small{display:block;margin-top:12px}
.reader-disclosure a{display:block;min-height:32px;color:#E7DCC6}
.reader-disclosure blockquote{margin:8px 0 18px;padding-left:14px;border-left:2px solid #62563d;color:#bbb}
.reader-research{display:grid;gap:4px;border-block:1px solid #252525;padding:18px 0;margin-block:20px;color:#E7DCC6}
.reader-research small{font-size:.82rem;color:#999}
.edition-actions .quiet{min-height:48px;border-radius:999px}
.reader-feedback[aria-pressed=true]{border-color:#BAA578;color:#E7DCC6}
.reader-detail-trigger {display:flex;align-items:center;justify-content:center;min-height:48px;width:100%;margin:24px 0 8px;border:1px solid #333;border-radius:999px;background:transparent;color:#E7DCC6;font:inherit;font-weight:600;}
.reader-details {width:min(100%,560px);max-width:100%;margin:auto auto 0;max-height:75dvh;overflow:auto;border-radius:24px 24px 0 0;padding:20px 16px max(20px,env(safe-area-inset-bottom));}
.reader-details section h2 {font-size:1.15rem;margin:8px 0;}
.reader-research {border:0;display:block;margin:12px 0;padding:12px 0;min-height:48px;}
</style>
