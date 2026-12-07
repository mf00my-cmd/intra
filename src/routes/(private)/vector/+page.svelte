<script lang="ts">
  import { untrack,onMount } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  import { vectorAction } from '../../../lib/library/vector-client';
  import { feedbackActions, feedbackLabels, kindLabels, privacyLabels, type PrivacyMode, type SourceRef } from '../../../lib/library/vector';
  let {data}:PageProps = $props();
  const tabs = [['new','Новое'],['focus','Фокус'],['working','В работе'],['history','История']];
  const statuses:Record<string,string> = {queued:'В очереди',running:'Выполняется',done:'Завершено',failed:'Ошибка',blocked:'Приостановлено',cancelled:'Отменено'};
  const stages:Record<string,string> = {queued:'ожидание',extract:'наблюдения',analyse:'анализ',critique:'критическая проверка',done:'сохранено'};
  const sourceTypes = {entry:'Запись',section:'Тема',task:'Задача',material:'Материал',vector:'Ориентир'};
  const date = (value:number) => new Date(value).toLocaleString('ru');
  let error = $state('');
  let message = $state('');
  let busy = $state(false);
  let external = $state(false);
  let notifications = $state(false);
  let answers = $state<Record<string,string>>({});
  let paused = $state(false);
  let confirmed = $state(false);
  $effect(() => {
    external = Boolean(data.settings.autonomy_at);
    notifications = Boolean(data.settings.vector_push);
    paused = Boolean(data.settings.paused);
  });
  onMount(() => {
    const interval = setInterval(() => {
      if (data.tab==='new' && data.settings.autonomy_at && !busy && document.visibilityState==='visible') void invalidateAll();
    },12000);
    return () => clearInterval(interval);
  });
  let activeChoice = $state<SourceRef>();
  type Choice = SourceRef & {title:string};
  let found = $state<Choice[]>();
  let search = $state('');
  let source = $state<{mode:PrivacyMode|null;effective:PrivacyMode;title:string;text:string}>();
  let mode = $state<PrivacyMode | ''>('');
  let question = $state('');
  let selection = $state<{start:number;length:number}>();
  let preview = $state<{digest:string;truncated:boolean;fragments:{key:string;title:string;content:string;mode:PrivacyMode;when:number|null;events:string[]}[]}>();
  let staged = $state<{root:SourceRef;question:string;selected:{source:SourceRef;start:number;length:number}[]}>();
  const choices = $derived(found ?? data.sources);
  let title = $state('');
  let summary = $state('');
  let profileType = $state('person');

  async function perform(work:()=>Promise<void>) {
    if (busy) return;
    busy = true;
    error = '';
    message = '';
    try { await work(); }
    catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
  async function select(ref:SourceRef) {
    activeChoice = ref;
    source = undefined;
    selection = undefined;
    preview = undefined;
    confirmed = false;
    const response = await fetch('/api/vector?' + new URLSearchParams({kind:ref.kind,id:ref.id}));
    const details = await response.json();
    if (!response.ok) throw new Error(details.message);
    if (activeChoice?.id===ref.id && activeChoice.kind===ref.kind) {
      source = details;
      mode = details.mode ?? '';
    }
  }
  $effect(() => {
    const ref = data.sources.find((item) => item.kind===data.selectedKind && item.id===data.selectedId);
    if (data.tab==='run' && data.selectedId) {
      const kind = data.selectedKind;
      const id = data.selectedId;
      if (ref) void untrack(() => perform(() => select(ref)));
      else if (kind==='entry' || kind==='task' || kind==='section' || kind==='material' || kind==='vector') void untrack(() => perform(() => select({kind,id})));
    }
  });
  function find(event:SubmitEvent) {
    event.preventDefault();
    void perform(async () => {
      const response = await fetch('/api/vector?q='+encodeURIComponent(search));
      if (!response.ok) throw new Error('Поиск не выполнен.');
      found = (await response.json()).sources;
    });
  }
  function prepare(event:SubmitEvent) {
    event.preventDefault();
    if (!activeChoice) return;
    const spec = {root:activeChoice,question,selected:selection ? [{source:activeChoice,...selection}] : []};
    void perform(async () => { staged = spec; confirmed = false; preview = await vectorAction({action:'preview',spec}); });
  }
  function launch() {
    void perform(async () => {
      if (!preview || !staged) return;
      await vectorAction({action:'enqueue',spec:staged,digest:preview.digest});
      preview = undefined;
      message = 'Задание добавлено в очередь.';
      await invalidateAll();
    });
  }
  function update(command:Record<string,unknown>,text?:string) {
    void perform(async () => { await vectorAction(command); if (text) message = text; await invalidateAll(); });
  }
</script>

<svelte:head><title>INTRA · Вектор</title></svelte:head>
<a class="back" href="/"><Icon name="back" size={18} />Главная</a>
<div class="vector-header library-heading">
  <h1>Вектор</h1>
  <a class="quiet" href={data.tab==='settings' ? '?tab='+data.settingsReturn : '?tab=settings&return='+data.tab} aria-current={data.tab==='settings'?'page':undefined}>Настройки</a>
</div>
<nav class="library-utilities vector-nav" aria-label="Пространства Вектора">
  <a class="quiet" href="?tab=directions" aria-current={data.tab==='directions'?'page':undefined}>Ориентиры</a>
  <a class="quiet" href="/vector/research?view=library">Научная база</a>
  <a class="quiet" href="?tab=profiles" aria-current={data.tab==='profiles'?'page':undefined}>Профили</a>
</nav>
<nav class="library-tabs vector-tabs" aria-label="Вкладки Вектора">
  {#each tabs as [id,label] (id)}<a href={'?tab='+id} aria-current={data.tab===id?'page':undefined}>{label}</a>{/each}
</nav>
{#if error}<p role="alert" class="library-alert">{error}</p>{/if}
{#if message}<p role="status">{message}</p>{/if}

{#if data.tab==='profiles' || data.tab==='directions'}
  <section class="library-block">
    <h2>{data.tab==='profiles'?'Профили':'Ориентиры'}</h2>
    <details class="vector-disclosure">
      <summary>{data.tab==='profiles'?'Новый профиль':'Новый ориентир'}</summary>
      <form class="stack-form" onsubmit={(event) => {
        event.preventDefault();
        void perform(async () => {
          const saved = await vectorAction<{id:string}>({action:'save',kind:data.tab==='profiles'?'profile':'direction',title,summary,profileType});
          await goto('/vector/item/'+saved.id);
        });
      }}>
        <label>Название<input bind:value={title} required maxlength="120" /></label>
        {#if data.tab==='profiles'}
          <label>Тип профиля<select aria-label="Тип профиля" bind:value={profileType}><option value="person">Человек</option><option value="project">Проект</option>
            <option value="event">Событие</option><option value="concept">Концепция</option><option value="question">Вопрос</option>
            <option value="other">Другой объект</option></select></label>
        {/if}
        <label>Описание<textarea bind:value={summary} maxlength="8000" rows="3"></textarea></label>
        <button class="quiet" disabled={busy}>Сохранить</button>
      </form>
    </details>
  </section>
{/if}

{#if data.tab==='run' || data.tab==='settings'}
  {#if data.tab==='settings'}
    <section class="library-block">
      <h2>Провайдер и очередь</h2>
      <dl class="vector-diagnostics">
        <dt>Подключение</dt><dd>{data.available?'Настроено':'Требуется настройка сервера'}</dd>
        <dt>Проверка</dt><dd>{data.probe?.status ? data.probe.status==='ok' ? 'Подключение подтверждено' : 'Проверка завершилась ошибкой' : 'Не запускалась'}</dd>
        <dt>Модели</dt><dd>{[...new Set(Object.values(data.models).filter(Boolean))].join(', ') || '—'}</dd>
        <dt>Очередь</dt><dd>{Number(data.activity?.queued ?? 0)} ждут · {Number(data.activity?.running ?? 0)} выполняются · {Number(data.activity?.blocked ?? 0)} заблокировано</dd>
        <dt>Последний анализ</dt><dd>{data.activity?.last ? date(Number(data.activity.last)) : '—'}</dd>
        <dt>Запросы за месяц</dt><dd>{data.usage.requests} / {data.requestLimit}</dd>
        <dt>Токены по отчётам API</dt><dd>{data.usage.input_tokens} вход · {data.usage.output_tokens} выход</dd>
        <dt>Оценка расходов</dt><dd>{(data.usage.charged_micro/1000000).toFixed(2)} ₽ / {data.budget} ₽</dd>
      </dl>
      <button class="quiet" disabled={busy || !data.available} onclick={() => update({action:'probe'},'Провайдер ответил на тестовый запрос без личных данных.')}>Проверить подключение</button>
    </section>
    <section class="library-block">
      <h2>Передача данных</h2>
      <form class="stack-form vector-preferences" onsubmit={(event) => { event.preventDefault(); update({action:'autonomy',enabled:external,push:notifications,paused},'Настройки сохранены.'); }}>
        <label><input type="checkbox" bind:checked={external} /> Разрешить Вектору фоновый анализ тем, записей, задач, материалов, ориентиров и архива у настроенного провайдера</label>
        <p class="task-meta">Скрытые ветки входят в фоновый анализ. Корзина и закрытые источники исключаются. Действующие лимиты расходов сохраняются.</p>
        <label><input type="checkbox" bind:checked={notifications} disabled={!external} /> Уведомлять о значимых результатах на устройствах с активной подпиской</label>
        <label><input type="checkbox" bind:checked={paused} /> Приостановить обработку</label>
        <button class="quiet" disabled={busy}>Сохранить разрешения</button>
      </form>
    </section>
    {#if data.jobs.length}<section class="library-block"><h2>Последние задания</h2>
      {#each data.jobs as job (job.id)}
        <article class="vector-card">
          <strong>{statuses[job.state]} · {stages[job.stage] ?? job.stage}</strong><small>{date(job.created)}{job.automatic?' · автоматически':''}</small>
          {#if job.error}<p>{job.error}</p>{/if}
          {#if job.sources.length}<details class="vector-disclosure"><summary>Источники задания</summary>
            {#each job.sources as input (input.href)}<a class="material-result" href={input.href}>{input.title}</a>{/each}
          </details>{/if}
          <div class="library-utilities">
            {#if ['queued','running','blocked'].includes(job.state)}<button class="quiet" onclick={() => update({action:'cancel',id:job.id})}>Отменить</button>{/if}
            {#if job.retry}<button class="quiet" onclick={() => update({action:'resume',id:job.id})}>Вернуть в очередь</button>{/if}
          </div>
        </article>
      {/each}
      <button class="quiet" onclick={() => invalidateAll()}>Обновить состояние</button>
    </section>{/if}
  {/if}
  <section class="library-block vector-context">
    <h2>{data.tab==='run'?'Новый анализ':'Разрешения источников'}</h2>
    {#if data.tab==='run' && (!data.available || !data.settings.external)}
      <p class="library-empty">Для запуска настройте провайдера и разрешите передачу данных.</p>
      <a class="quiet" href="?tab=settings">Открыть настройки</a>
    {/if}
    <form class="search-bar" onsubmit={find}>
      <input type="search" aria-label="Поиск источника" placeholder="Поиск источника" bind:value={search} maxlength="180" />
      <button class="quiet" disabled={busy}>Найти</button>
    </form>
    <div class="vector-sources" aria-label="Источники">
      {#each choices as item (item.kind+item.id)}
        <button class="quiet" aria-pressed={activeChoice?.id===item.id && activeChoice.kind===item.kind}
          onclick={() => { void perform(() => select(item)); }}>{item.title || 'Без заголовка'} · {sourceTypes[item.kind]}</button>
      {/each}
    </div>
    {#if source && activeChoice}
      <h3>{source.title || 'Без заголовка'}</h3>
      <p class="task-meta">{privacyLabels[source.effective]}</p>
      {#if data.tab==='settings'}
        <form class="stack-form" onsubmit={(event) => {
          event.preventDefault();
          if (!activeChoice) return;
          const ref = activeChoice;
          void perform(async () => {await vectorAction({action:'policy',source:ref,mode:mode||null}); await select(ref); message='Правило источника сохранено.';});
        }}>
          <label>Доступ<select bind:value={mode}><option value="">По правилам родительской темы</option>
            {#each Object.entries(privacyLabels) as [key,label] (key)}<option value={key}>{label}</option>{/each}
          </select></label>
          <button class="quiet" disabled={busy}>Сохранить правило</button>
        </form>
      {:else}
        <form class="stack-form" onsubmit={prepare}>
          <label>Вопрос для анализа<textarea bind:value={question} maxlength="400" rows="2" oninput={() => {preview=undefined;}}></textarea></label>
          {#if source.effective==='selected'}
            <label>Выделите фрагмент текста (до 1600 знаков)
              <textarea readonly value={source.text} rows="5" onselect={(event) => {
                const input = event.currentTarget;
                const length = input.selectionEnd-input.selectionStart;
                selection = length>0 ? {start:input.selectionStart,length:Math.min(length,1600)} : undefined;
                preview=undefined;
              }}></textarea>
            </label>
            {#if selection}<p>Выбрано знаков: {selection.length}</p>{/if}
          {/if}
          <button class="quiet" disabled={busy}>Проверить контекст</button>
        </form>
      {/if}
    {/if}
  </section>
  {#if preview}<section class="library-block">
    <h2>Контекст для передачи</h2>
    {#if preview.truncated}<p class="task-meta">Контекст неполон. Часть источников или текста исключена по правилам доступа и объёму.</p>{/if}
    {#if staged?.question}<p><strong>Вопрос</strong> · {staged.question}</p>{/if}
    {#each preview.fragments as fragment (fragment.key)}
      <article class="vector-card"><strong>{fragment.key} · {fragment.title || 'Без заголовка'}</strong>
        <small>{privacyLabels[fragment.mode]}{fragment.when ? ' · '+date(fragment.when):''}</small>
        {#if fragment.content}<p class="vector-summary">{fragment.content}</p>{/if}
        {#each fragment.events as event}<small>{event}</small>{/each}
      </article>
    {/each}
    <label class="vector-consent"><input type="checkbox" bind:checked={confirmed} /> Передать показанные сведения провайдеру для этого анализа</label>
    <button class="quiet" disabled={busy || !confirmed || !data.available || !data.settings.external} onclick={() => { launch(); confirmed=false; }}>Запустить анализ</button>
  </section>{/if}
{:else}
  {#if ['new','focus','working','history'].includes(data.tab)}
    <div class="library-utilities vector-run"><a class="quiet" href="?tab=run">Новый анализ</a></div>
  {/if}
  {#if data.tab==='new'}
    <p class="vector-work-status" aria-live="polite">
      {#if !data.settings.autonomy_at}<a href="?tab=settings&return=new">Фоновая работа выключена</a>
      {:else if !data.available}Фоновая работа ожидает подключения провайдера
      {:else if data.settings.paused}Фоновая работа на паузе
      {:else if Number(data.activity?.blocked ?? 0)>0}Фоновая работа ожидает настройки или доступного бюджета
      {:else if Number(data.activity?.running ?? 0)>0}Вектор сопоставляет сведения
      {:else if !data.progress?.baseline_done || Number(data.progress?.pending ?? 0)>0 || Number(data.activity?.queued ?? 0)>0}
        Вектор изучает материалы · в ожидании {Number(data.progress?.pending ?? 0)}
      {:else}Вектор отслеживает изменения{/if}
    </p>
    {#each data.questions as item (String(item.id))}
      {@const id = String(item.id)}
      <article class="vector-card vector-editorial">
        <small>Вопрос Вектора</small><h3>{item.prompt}</h3><p>{item.reason}</p>
        <details class="vector-disclosure"><summary>Ответить</summary>
          <form class="stack-form" onsubmit={(event) => {event.preventDefault(); void perform(async () => {
            const result = await vectorAction<{href:string}>({action:'question',id,value:'answer',answer:answers[id]});
            await goto(result.href);
          });}}>
            <label>Ваш ответ<textarea bind:value={answers[id]} rows="3" maxlength="8000" required></textarea></label>
            <button class="quiet" disabled={busy}>Сохранить ответ</button>
          </form>
        </details>
        <div class="library-utilities">
          <button class="quiet" disabled={busy} onclick={() => update({action:'question',id,value:'later'})}>Отложить</button>
          <button class="quiet" disabled={busy} onclick={() => update({action:'question',id,value:'dismiss'})}>Пропустить</button>
        </div>
      </article>
    {/each}
  {/if}
  {#if !data.feed.items.length}<p class="library-empty">{data.tab==='profiles'?'Профилей пока нет.':data.tab==='directions'?'Ориентиров пока нет.':'Здесь пока нет аналитических результатов.'}</p>{/if}
  {#each data.feed.items as item (item.id)}
    <article class="vector-card vector-editorial">
      <small>{kindLabels[item.kind]}{item.review || item.changed ? ' · нужен пересмотр' : ''}</small>
      <h3><a href={'/vector/item/'+item.id}>{item.title}</a></h3>
      {#each (item.payload.narrative || item.payload.summary || '').split(/\n\s*\n/).filter(Boolean) as paragraph}
        <p class="vector-summary">{paragraph}</p>
      {/each}
      {#if item.sources.length || item.payload.grounds || item.payload.alternatives || item.payload.verification}
        <details class="vector-disclosure"><summary>Основания и источники</summary>
          {#if item.payload.grounds}<p>{item.payload.grounds}</p>{/if}
          {#if item.payload.alternatives}<p><strong>Альтернатива</strong> · {item.payload.alternatives}</p>{/if}
          {#if item.payload.verification}<p><strong>Когда пересмотреть</strong> · {item.payload.verification}</p>{/if}
          <div class="library-utilities">{#each item.sources as citation}<a class="back" href={citation.href}>{citation.label}</a>{/each}</div>
        </details>
      {/if}
      {#if item.origin==='ai' && !item.unavailable && !item.scrubbed}
        <details class="vector-disclosure"><summary>Действия</summary>
          <div class="library-utilities">
            {#each feedbackActions as action (action)}
              <button class="quiet" disabled={busy || item.state===action} onclick={() => update({action:'feedback',id:item.id,value:action})}>{feedbackLabels[action]}</button>
            {/each}
          </div>
        </details>
      {/if}
    </article>
  {/each}
  <nav class="library-utilities" aria-label="Страницы Вектора">
    {#if data.page>1}<a class="quiet" href={'?tab='+data.tab+'&p='+(data.page-1)}>Назад</a>{/if}
    {#if data.feed.more}<a class="quiet" href={'?tab='+data.tab+'&p='+(data.page+1)}>Дальше</a>{/if}
  </nav>
{/if}
