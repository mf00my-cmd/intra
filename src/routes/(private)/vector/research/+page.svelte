<script lang="ts">
  import { goto,invalidateAll } from '$app/navigation';
  import ContextExchange from '../../../../lib/components/ContextExchange.svelte';
  import Icon from '../../../../lib/components/Icon.svelte';
  import { vectorAction } from '../../../../lib/library/vector-client';
  import type { PageProps } from './$types';
  let {data}:PageProps=$props();
  let query=$state(''), approved=$state(false), standing=$state(false), busy=$state(false), error=$state('');
  let document=$state('');
  let importedTitle=$state(''), provenance=$state(''), imported=$state('');
  const states:Record<string,string>={queued:'В очереди',running:'Источники и анализ',done:'Готово',blocked:'Ожидает настройки или бюджета',failed:'Требует внимания',cancelled:'Отменено'};
  const errors:Record<string,string>={search:'Научные реестры недоступны.',budget:'Лимит обращений к ИИ исчерпан.',context:'Разрешения или доступность сведений изменились.',response:'Ответ модели не прошёл проверку.',expired:'Задание прервано.',source:'Первичный источник удалён.',document:'Документ недоступен или текст не извлечён.'};
  const itemQuery=$derived(data.item ? '&item='+encodeURIComponent(data.item) : '');
  async function act(command:Record<string,unknown>,navigate=false) {
    if (busy) return;
    busy=true;error='';
    try {
      const result=await vectorAction<{id?:string}>(command);
      if (navigate && result.id) await goto('?view=projects&id='+result.id+itemQuery);
      else await invalidateAll();
    } catch (reason) {error=(reason as Error).message;}
    finally {busy=false;}
  }
  async function submit(event:SubmitEvent) {
    event.preventDefault();
    const text=query.trim();
    if (standing) await act({action:'researchTopic',query:text,add:true,public:approved});
    else await act({action:'research',query:text,item:data.item,document:document||null,public:approved},true);
  }
  function save(event:SubmitEvent,id:string) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget as HTMLFormElement);
    void act({action:'scienceSave',id,status:fields.get('status'),notes:fields.get('notes'),
      material:fields.get('material')||null,save:fields.get('save')==='on'});
  }
  $effect(()=>{
    if (!data.statuses.some((row)=>row.state==='queued'||row.state==='running')) return;
    const timer=setInterval(()=>void invalidateAll(),9000);
    return ()=>clearInterval(timer);
  });
</script>

<svelte:head><title>INTRA · Исследования</title></svelte:head>
<a class="back" href={data.item?'/vector/item/'+data.item:'/vector'}><Icon name="back" size={18} />Вектор</a>
<div class="library-heading"><h1>{data.mode==='library'?'Научная база':'Исследования'}</h1></div>
<nav class="library-tabs" aria-label="Исследования Вектора">
  <a href={'?view=projects'+itemQuery} aria-current={data.mode==='projects'?'page':undefined}>Исследования</a>
  <a href={'?view=library'+itemQuery} aria-current={data.mode==='library'?'page':undefined}>Научная база</a>
</nav>
{#if data.itemTitle}<p class="task-meta">{data.itemTitle}</p>{/if}
{#if error}<p role="alert" class="library-alert">{error}</p>{/if}
{#if data.statuses.length}
  <p class="task-meta" role="status">{data.statuses.map((row)=>states[String(row.state)]+' · '+row.n).join(' / ')}</p>
{/if}

{#snippet sourceCard(source:Record<string,unknown>)}
  <article class="vector-card science">
    <small>{String(source.registry)} · {source.full_text_excerpt?'Доступен фрагмент полного текста':source.access==='abstract'?'Доступна аннотация':'Библиографическая запись'}</small>
    <h3><a href={String(source.url)} rel="noreferrer">{String(source.title)}</a></h3>
    <p class="task-meta">{[source.authors,source.year,source.venue,source.kind].filter(Boolean).join(' · ')}</p>
    {#if source.doi}<p class="task-meta">DOI {source.doi}</p>{/if}
    {#if source.isbn}<p class="task-meta">ISBN {source.isbn}</p>{/if}
    {#if source.reason}<p>{source.reason}</p>{/if}
    {#if source.evidence || source.limitations || source.excerpt || source.full_text_excerpt}
      <details><summary>Основания и ограничения</summary>
        {#if source.evidence}<p>{source.evidence}</p>{/if}
        {#if source.full_text_excerpt}<p>Фрагмент полного текста · {String(source.full_text_excerpt)}</p>{/if}
        {#if source.limitations}<p>{source.limitations}</p>{/if}
        {#if source.excerpt}<blockquote>{source.excerpt}</blockquote>{/if}
      </details>
    {/if}
    {#if source.registry==='Open Library' || source.kind==='book'}
      <a class="quiet" href={'https://books.yandex.ru/search?query='+encodeURIComponent(String(source.title))} rel="noreferrer">Поиск в Яндекс Книгах</a>
    {/if}
    {#if source.material_id}<a class="quiet" href={'/materials/item/'+source.material_id}>Материал INTRA</a>{/if}
    <details><summary>Чтение и заметки</summary>
      <form onsubmit={(event)=>save(event,String(source.id))}>
        <label>Статус <select name="status" value={String(source.status)}>
          <option value="new">Новый</option><option value="saved">Сохранён</option><option value="reading">Изучаю</option><option value="read">Изучен</option>
        </select></label>
        <label>Личные заметки <textarea name="notes" rows="3" maxlength="4000" value={String(source.notes ?? '')}></textarea></label>
        <label>Привязать загруженный оригинал <select name="material" value={String(source.material_id ?? '')}>
          <option value="">Существующая привязка</option>
          {#each data.materials as material (material.id)}<option value={material.id}>{material.title}</option>{/each}
        </select></label>
        <label class="check"><input type="checkbox" name="save" /> Сохранить в Материалы</label>
        <button class="quiet" type="submit" disabled={busy}>Сохранить</button>
      </form>
    </details>
    {#if source.material_id}
      <button class="quiet" onclick={()=>{document=String(source.material_id);void goto('?view=projects&compose=ask'+itemQuery);}}>Изучить загруженный документ</button>
    {/if}
  </article>
{/snippet}

{#if data.mode==='library'}
  {#if !data.rows.length}<p class="library-empty">Проверенные источники появятся после исследования.</p>{/if}
  {#each data.rows as source (source.id)}{@render sourceCard(source)}{/each}
{:else}
  {#if data.selected}
    <section class="library-block">
      <h2>{data.selected.query}</h2>
      <p class="task-meta">{states[data.selected.state]}</p>
      {#if data.selected.origin==='import'}<p class="task-meta">Внешнее исследование · {data.selected.provenance}. Ожидает проверки.</p>{/if}
      {#if data.selected.report}
        <p class="vector-summary">{data.selected.report.summary}</p>
        <details><summary>Ограничения исследования</summary><p>{data.selected.report.limits}</p>
          {#if data.selected.report.incomplete}<p>Часть реестров или сведений была недоступна.</p>{/if}
        </details>
        <ContextExchange kind="research" id={data.selected.id} />
      {/if}
      {#if data.study}<details class="library-block" open={!!data.fragmentQuery || data.fragmentPage>1}>
        <summary>Прогресс чтения · {data.study.chunks} фрагм.</summary>
        <p class="task-meta">{data.study.complete ? (data.study.missing ? 'Изучено частично' : 'Извлечение завершено') : 'Чтение продолжается'}
          {data.study.missing ? ' · недоступные части: '+data.study.missing : ''}</p>
        <form method="GET">
          <input type="hidden" name="id" value={data.selected.id} />
          {#if data.item}<input type="hidden" name="item" value={data.item} />{/if}
          <label>Поиск по документу <input name="q" value={data.fragmentQuery} maxlength="120" /></label>
          <button class="quiet" type="submit">Найти</button>
        </form>
        {#if data.documentId}<a class="quiet" href={'/materials/item/'+data.documentId}>Открыть оригинал</a>{/if}
        {#each data.fragments as fragment}
          {@const pageNumber=/^Страница (\d+)/.exec(String(fragment.locator))?.[1]}
          {#if data.pdfAsset && pageNumber}
            <a class="quiet" href={'/media/'+data.pdfAsset+'#page='+pageNumber} target="_blank" rel="noopener">{fragment.locator}</a>
          {:else}<p class="task-meta">{fragment.locator}</p>{/if}
          <p>{fragment.summary}</p>
        {/each}
        {#if data.fragmentPage>1}<a class="quiet" href={'?id='+data.selected.id+itemQuery+'&fragments='+(data.fragmentPage-1)+'&q='+encodeURIComponent(data.fragmentQuery)}>Назад</a>{/if}
        {#if data.moreFragments}<a class="quiet" href={'?id='+data.selected.id+itemQuery+'&fragments='+(data.fragmentPage+1)+'&q='+encodeURIComponent(data.fragmentQuery)}>Далее</a>{/if}
      </details>{/if}
      {#each data.selected.sources as source (source.id)}{@render sourceCard(source)}{/each}
    </section>
  {/if}
  {#if !data.compose}<div class="library-utilities">
    <a class="quiet" href={'?view=projects&compose=ask'+itemQuery}>Новое исследование</a>
    <a class="quiet" href={'?view=projects&compose=import'+itemQuery}>Импортировать внешнее исследование</a>
  </div>{/if}
  {#if data.compose==='ask'}<section class="library-block">
    <h2>Новое исследование</h2>
    <form onsubmit={submit}>
      <label>Публичный научный вопрос <input bind:value={query} minlength="5" maxlength="160" required placeholder="Например, исследования эффекта интервального обучения" /></label>
      <label class="check"><input type="checkbox" bind:checked={approved} required /> Вопрос можно отправить научным реестрам</label>
      {#if !standing}<label>Документ из Материалов <select bind:value={document}><option value="">Без документа</option>
        {#each data.materials as material (material.id)}<option value={material.id}>{material.title}</option>{/each}
      </select></label>{/if}
      <label class="check"><input type="checkbox" bind:checked={standing} /> Разрешить Вектору самостоятельно исследовать этот вопрос</label>
      <button class="quiet" type="submit" disabled={busy}>{standing?'Разрешить':'Начать исследование'}</button>
    </form>
    {#if data.topics.length}
      <h3>Разрешённые публичные вопросы</h3>
      {#each data.topics as topic (topic.id)}
        <p>{topic.query} <button class="quiet" onclick={()=>act({action:'researchTopic',query:topic.query,add:false,public:true})}>Убрать</button></p>
      {/each}
    {/if}
  </section>{/if}
  {#if data.compose==='import'}<section class="library-block">
    <h2>Импортировать внешнее исследование</h2>
    <form onsubmit={(event)=>{event.preventDefault();void act({action:'researchImport',query:importedTitle,text:imported,provenance,item:data.item},true);}}>
      <label>Вопрос <input bind:value={importedTitle} required minlength="5" maxlength="160" /></label>
      <label>Происхождение <input bind:value={provenance} required minlength="2" maxlength="180" placeholder="Модель, автор или адрес" /></label>
      <label>Результат <textarea bind:value={imported} required maxlength="9500" rows="7"></textarea></label>
      <button class="quiet" type="submit" disabled={busy}>Сохранить для проверки</button>
    </form>
  </section>{/if}
  {#if !data.rows.length}<p class="library-empty">Исследований пока нет.</p>{/if}
  {#each data.rows as research (research.id)}
    <article class="vector-card science">
      <a href={'?view=projects&id='+research.id+itemQuery}>{research.query}</a>
      <p class="task-meta">{states[String(research.state)]}{research.error?' · '+(errors[String(research.error)] ?? 'Повторите попытку после проверки подключения.'):''}</p>
      {#if ['failed','blocked','cancelled'].includes(String(research.state)) && research.error!=='source'}
        <button class="quiet" onclick={()=>act({action:'researchControl',id:research.id,retry:true})}>Повторить</button>
      {:else if ['queued','running'].includes(String(research.state))}
        <button class="quiet" onclick={()=>act({action:'researchControl',id:research.id,retry:false})}>Отменить</button>
      {/if}
    </article>
  {/each}
{/if}
{#if data.more || data.page>1}
  <nav class="library-utilities" aria-label="Страницы">
    {#if data.page>1}<a class="quiet" href={'?view='+data.mode+'&p='+(data.page-1)+itemQuery}>Назад</a>{/if}
    {#if data.more}<a class="quiet" href={'?view='+data.mode+'&p='+(data.page+1)+itemQuery}>Далее</a>{/if}
  </nav>
{/if}

<style>
  .science { margin-block:.7rem;overflow-wrap:anywhere }
  .science h3 { margin-block:.35rem }
  form { display:grid;gap:.75rem;margin-block:.85rem; }
  label:not(.check) { display:grid;gap:.35rem; }
  input:not([type=checkbox]), select, textarea { width:100%;min-width:0; }
  input[type=checkbox] { width:1rem;height:1rem;vertical-align:middle; }
  textarea { resize:vertical; }
  details { margin-block:.65rem; }
  .vector-summary { white-space:pre-wrap;overflow-wrap:anywhere; }
</style>
