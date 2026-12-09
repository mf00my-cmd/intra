<script lang="ts">
  import { untrack,onMount } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  import { vectorAction } from '../../../lib/library/vector-client';
  import { feedbackActions, feedbackLabels, kindLabels, privacyLabels, type PrivacyMode, type SourceRef } from '../../../lib/library/vector';
  let {data}:PageProps = $props();
  const importance={ordinary:'Обычная',elevated:'Повышенная',critical:'Критическая'};
  const statuses:Record<string,string> = {queued:'В очереди',running:'Выполняется',done:'Завершено',failed:'Ошибка',blocked:'Приостановлено',cancelled:'Отменено'};
  const stages:Record<string,string> = {queued:'ожидание',extract:'наблюдения',analyse:'анализ',critique:'критическая проверка',done:'сохранено'};
  const sourceTypes = {entry:'Запись',section:'Тема',task:'Задача',material:'Материал',vector:'Ориентир'};
  const date = (value:number) => new Date(value).toLocaleString('ru');
  let error = $state('');
  let message = $state('');
  let busy = $state(false);
  let singleId = $state<string>();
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
  let scope = $state<'targeted'|'expanded'>('targeted');
  let selection = $state<{start:number;length:number}>();
  let preview = $state<{digest:string;truncated:boolean;privacyExcluded?:boolean;packetized?:boolean;fragments:{key:string;title:string;content:string;reason?:string;mode:PrivacyMode;when:number|null;events:string[]}[]}>();
  let staged = $state<{root:SourceRef;question:string;scope:'targeted'|'expanded';selected:{source:SourceRef;start:number;length:number}[]}>();
  let sourceKind = $state<'entry'|'section'|'all'>('all');
  const choices = $derived((found ?? data.sources).filter(item=>data.tab!=='run' || sourceKind==='all' || item.kind===sourceKind));
  function chooseKind(kind:'entry'|'section'|'all') {
    sourceKind=kind;
    activeChoice=undefined;source=undefined;selection=undefined;preview=undefined;staged=undefined;confirmed=false;found=undefined;search='';
  }
  $effect(()=>{
    data.tab;
    untrack(()=>{preview=undefined;staged=undefined;confirmed=false;});
  });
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
    if(data.tab==='run')sourceKind=ref.kind==='entry'||ref.kind==='section'?ref.kind:'all';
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
    const spec = {root:activeChoice,question,scope,selected:selection ? [{source:activeChoice,...selection}] : []};
    void perform(async () => { staged = spec; confirmed = false; preview = await vectorAction({action:'preview',spec}); });
  }
  function runSingle(id:string) {
    if (!data.controlled || !data.settings.paused || !data.settings.external || !data.available || data.controlled.expired || data.controlled.dailyRemaining<=0 || data.controlled.trialRemaining<=0) return;
    if (!window.confirm('Запустить только выбранное задание? '+(!data.controlled.started?'Начнётся 30-дневный испытательный период. ':'')+'Остаток бюджета сегодня: '+data.controlled.dailyRemaining.toFixed(2)+' ₽. Глобальная пауза сохранится.')) return;
    void perform(async () => {
      singleId=id;
      try {
        if (!data.controlled?.started) await vectorAction({action:'startTrial',confirm:true});
        const result=await vectorAction<{state:string;error?:string}>({action:'single',id,confirm:true});
        message=result.state==='done'?'Задание завершено.':result.state==='blocked'?'Задание остановлено ограничителем.':result.state==='failed'?'Задание завершилось ошибкой.':'Проверьте состояние задания; повторно не запускайте до обновления.';
      } finally {singleId=undefined;await invalidateAll();}
    });
  }
  function launch() {
    void perform(async () => {
      if (!preview || !staged || !confirmed || data.tab!=='run') return;
      await vectorAction({action:'enqueue',spec:staged,digest:preview.digest});
      preview = undefined;
      message = 'Задание добавлено в очередь.';
      if(data.controlled) await goto('/vector?tab=diagnostics');
      else await invalidateAll();
    });
  }
  async function preference(kind:'enabled'|'paused'|'push',value:boolean) {
    await perform(async () => {
      try {
        await vectorAction({action:'autonomy',enabled:kind==='enabled'?value:external,paused:kind==='paused'?value:paused,push:kind==='push'?value:notifications});
      } finally {
        await invalidateAll();
        external=Boolean(data.settings.autonomy_at);
        paused=Boolean(data.settings.paused);
        notifications=Boolean(data.settings.vector_push);
      }
    });
  }
  function update(command:Record<string,unknown>,text?:string) {
    void perform(async () => { await vectorAction(command); if (text) message = text; await invalidateAll(); });
  }
</script>

<svelte:head><title>INTRA · Вектор</title></svelte:head>
{#if data.tab==='new' || data.tab==='memory'}
  <h1 class="sr-only">Вектор</h1>
  <nav class="vector-primary-nav" aria-label="Пространства Вектора">
    <a href="/vector" aria-current={data.tab==='new'?'page':undefined}>Открытия</a>
    <a href="/vector?tab=memory" aria-current={data.tab==='memory'?'page':undefined}>Память</a>
  </nav>
{:else}
  <h1 class="vector-page-title">{({history:'История',profiles:'Профили',directions:'Ориентиры',run:'Новый анализ',settings:'Настройки',diagnostics:'Задания',job:'Результаты анализа',focus:'Открытия',working:'Открытия'} as Record<string,string>)[data.tab] ?? 'Вектор'}</h1>
  <a class="back" href={data.tab==='settings' ? '/vector?tab='+data.settingsReturn : '/vector'}>{data.tab==='settings'?'Вернуться':'Открытия'}</a>
{/if}
{#if data.tab==='new' && Number(data.activity?.running ?? 0)>0}
  <a class="vector-live" href="?tab=diagnostics">
    <Icon name="vector" size={32}/>
    <span><small>Изучаю</small><strong>{data.activityLabel==='Обработка приостановлена'?'Выполняется выбранный анализ':data.activityLabel}</strong></span>
    <Icon name="chevron" size={16}/>
  </a>
{/if}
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

{#if data.tab==='memory' || data.tab==='job'}
  {@const result = data.tab==='job' ? data.jobView?.results : data.memory}
  {#if data.tab==='job'}
    <a class="back" href="?tab=diagnostics">← Задания</a>
    {#if data.jobView}
      <h2>Результаты анализа</h2>
      <p class="task-meta">{statuses[data.jobView.state] ?? data.jobView.state} · {date(data.jobView.updated)} · сохранено версий: {data.jobView.total}</p>
      <details class="vector-disclosure"><summary>Расходы задания · {data.jobView.usage.reduce((sum,row)=>sum+row.rub,0).toFixed(2)} ₽</summary>
        {#each data.jobView.usage as row (row.role)}
          <p>{stages[row.role] ?? row.role} · {row.rub.toFixed(2)} ₽</p>
          <p class="task-meta">{row.calls} выз. · {row.input} вход / {row.output} выход{row.uncertain?' · есть неподтверждённые начисления':''}</p>
        {/each}
      </details>
      {#if data.jobView.extraction}
        {@const coverage=data.jobView.extraction}
        <p>Охват извлечения · {coverage.covered ?? 0} / {coverage.total ?? 0} знаков</p>
        <progress max={Math.max(1,coverage.total??0)} value={coverage.covered??0}></progress>
        <p class="task-meta">Фрагменты: {coverage.completed} / {coverage.packets} · из кеша: {coverage.reused}</p>
        {#if data.jobView.synthesis}<p class="task-meta">Передано на анализ: {data.jobView.synthesis.submitted} / {data.jobView.synthesis.candidates} наблюдений</p>{/if}
        {#if data.jobView.state==='blocked'}<p class="task-meta">Для продолжения верни задание в очередь и запусти вручную. Сохранённые фрагменты используются повторно.</p>{/if}
      {/if}
      <p class="task-meta">Статус публикации — текущий, не исторический.</p>
    {:else}<p>Задание не найдено.</p>{/if}
  {:else}
    <h2 class="sr-only">Интеллектуальная память</h2>
    <form method="GET" class="stack-form">
      <input type="hidden" name="tab" value="memory" />
      <label><span class="sr-only">Поиск по знаниям</span><input type="search" name="q" placeholder="Что Вектор знает о…" value={data.query} maxlength="180" /></label>
      <label>Тип<select name="kind" value={data.kind}><option value="all">Все результаты</option><option value="observation">Наблюдения</option><option value="claim">Утверждения</option><option value="hypotheses">Гипотезы и прогнозы</option><option value="profile">Профили</option></select></label>
      <button class="quiet">Найти</button>
    </form>
  {/if}
  {#each result?.items ?? [] as item (item.version)}
    <article class="vector-card">
      <small>{kindLabels[item.kind]} · {date(item.at)}</small>
      <a class="material-result" href={'/vector/item/'+item.id+'?version='+item.version}>{item.title}</a>
      {#if !item.unavailable}
        <p>{item.summary}</p>
        {#if item.hypothesisStatus==='unconfirmed'}<p class="task-meta">Гипотеза не подтверждена</p>{/if}
        {#if item.truncated}<p class="task-meta">Контекст неполный</p>{/if}
        {#if item.changed}<p class="task-meta">Источники изменились</p>{/if}
        <small>Свидетельства: {item.evidence} · против: {item.against} · {item.publication==='edition'?'Редакционный материал':item.publication==='history'?'История':'Внутренняя память'}</small>
      {/if}
    </article>
  {:else}<p class="library-empty">Сохранённых результатов по этому запросу нет.</p>{/each}
  <nav class="library-utilities" aria-label="Страницы памяти">
    {#if data.page>1}<a class="quiet" href={'?'+new URLSearchParams({tab:data.tab,p:String(data.page-1),q:data.query,kind:data.kind,...(data.jobView?{id:data.jobView.id}:{})})}>Назад</a>{/if}
    {#if result?.more}<a class="quiet" href={'?'+new URLSearchParams({tab:data.tab,p:String(data.page+1),q:data.query,kind:data.kind,...(data.jobView?{id:data.jobView.id}:{})})}>Дальше</a>{/if}
  </nav>
{:else if data.tab==='run' || data.tab==='settings' || data.tab==='diagnostics'}
  {#if data.tab==='settings'}
    <section class="library-block">
      <h2>Автономная работа</h2>
      <dl class="vector-diagnostics">
        <dt>Состояние</dt><dd>{data.activityLabel}</dd>
        <dt>Архив</dt><dd>{!data.settings.autonomy_at ? 'Обход приостановлен' : data.progress?.baseline_done && !Number(data.progress?.pending ?? 0) ? 'Первичный обход завершён' : 'Обход и изучение продолжаются'}</dd>
        <dt>Основная модель</dt><dd>{data.models.analyse || 'Требуется настройка сервера'}</dd>
        <dt>Семантическая память</dt><dd>{data.semantic ? (data.embedded ? 'Доступна' : 'Индекс готовится') : 'Полнотекстовый поиск'}</dd>
        <dt>Расходы за месяц</dt><dd>{(data.usage.estimated_micro/1000000).toFixed(2)} ₽ / {data.budget} ₽</dd>
      </dl>
      <div class="stack-form vector-preferences">
        <label><input type="checkbox" checked={external} disabled={busy} onchange={(event)=>preference('enabled',event.currentTarget.checked)} /> Разрешить внешнему провайдеру анализ данных</label>
        <p class="task-meta">Доступ включает разрешённый архив. Явные исключения источников сохраняются. Согласие можно отозвать.</p>
        <label><input type="checkbox" checked={paused} disabled={busy || !external || Boolean(data.controlled)} onchange={(event)=>preference('paused',event.currentTarget.checked)} /> Приостановить обработку</label>
        <label><input type="checkbox" checked={notifications} disabled={busy || !external} onchange={(event)=>preference('push',event.currentTarget.checked)} /> Уведомлять о значимых результатах</label>
      </div>
      <a class="quiet" href="?tab=diagnostics">Диагностика</a>
    </section>
  {:else if data.tab==='diagnostics'}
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
        <dt>Задания</dt><dd>{Number(data.activity?.queued ?? 0)} готовы или отложены · {Number(data.activity?.running ?? 0)} выполняются</dd>
        <dt>Исходники в обходе</dt><dd>{Number(data.progress?.pending ?? 0)}</dd>
        <dt>Оценка по отчётам API</dt><dd>{(data.usage.estimated_micro/1000000).toFixed(2)} ₽</dd>
        <dt>Временный резерв</dt><dd>{(data.usage.reserved_micro/1000000).toFixed(2)} ₽</dd>
        <dt>Вызовы без точного отчёта</dt><dd>{(data.usage.uncertain_micro/1000000).toFixed(2)} ₽</dd>
      </dl>
      {#if data.controlled}
        <p class="task-meta">Контролируемый режим · глобальная пауза</p>
        <dl class="vector-diagnostics">
          <dt>Сегодня доступно</dt><dd>{data.controlled.dailyRemaining.toFixed(2)} ₽ / 20 ₽</dd>
          <dt>Записей сегодня</dt><dd>{data.controlled.entries} / 3</dd>
          <dt>Испытательный бюджет</dt><dd>{data.controlled.trialRemaining.toFixed(2)} ₽ / 500 ₽</dd>
          <dt>Испытание</dt><dd>{data.controlled.expired?'Завершено':data.controlled.started?'Начато '+date(data.controlled.started):'Начнётся при первом запуске'}</dd>
        </dl>
      {:else}
        <button class="quiet" disabled={busy || !data.available} onclick={() => update({action:'probe'},'Провайдер ответил на тестовый запрос без личных данных.')}>Проверить подключение</button>
      {/if}
    </section>
    <a class="quiet" href="?tab=run">Ручной анализ</a>
    {#if data.jobs.length}<section class="library-block"><h2>Последние задания</h2>
      {#each data.jobs as job (job.id)}
        <article class="vector-card">
          {#if ['done','blocked','failed','cancelled'].includes(job.state)}<a class="material-result" href={'?tab=job&id='+encodeURIComponent(job.id)}>Результаты анализа</a>{/if}
          <strong>{statuses[job.state]} · {stages[job.stage] ?? job.stage}</strong><small>{date(job.created)}{job.automatic?' · автоматически':''}</small>
          {#if job.error}<p>{job.error}</p>{/if}
          {#if job.sources.length}<details class="vector-disclosure"><summary>Источники задания</summary>
            {#each job.sources as input (input.href)}<a class="material-result" href={input.href}>{input.title}</a>{/each}
          </details>{/if}
          <div class="library-utilities">
            {#if data.controlled && job.singleEligible}
              <button class="quiet" disabled={busy || !data.settings.paused || !data.settings.external || !data.available || data.controlled.expired || data.controlled.dailyRemaining<=0 || data.controlled.trialRemaining<=0 || Number(data.activity?.running ?? 0)>0} onclick={()=>runSingle(job.id)}>{singleId===job.id?'Выполняется…':'Запустить одно задание'}</button>
            {/if}
            {#if ['queued','running','blocked'].includes(job.state)}<button class="quiet" disabled={busy} onclick={() => update({action:'cancel',id:job.id})}>Отменить</button>{/if}
            {#if job.retry}<button class="quiet" disabled={busy} onclick={() => update({action:'resume',id:job.id})}>Вернуть в очередь</button>{/if}
          </div>
        </article>
      {/each}
      <button class="quiet" onclick={() => invalidateAll()}>Обновить состояние</button>
    </section>{/if}
  {/if}
  {#if data.tab!=='settings' && (data.tab!=='run' || !preview)}<section class="library-block vector-context">
    <h2>{data.tab==='run'?'Что изучим?':'Разрешения источников'}</h2>
    {#if data.tab==='run'}
      <div class="analysis-types" aria-label="Тип источника">
        <button type="button" aria-pressed={sourceKind==='entry'} disabled={busy} onclick={()=>chooseKind('entry')}><Icon name="notes" size={24}/>Запись</button>
        <button type="button" aria-pressed={sourceKind==='section'} disabled={busy} onclick={()=>chooseKind('section')}><Icon name="other" size={24}/>Тема</button>
        <button type="button" aria-pressed={sourceKind==='all'} disabled={busy} onclick={()=>chooseKind('all')}>Все источники</button>
      </div>
    {/if}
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
      {#if data.tab==='diagnostics'}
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
          <label>Область анализа<select bind:value={scope} onchange={()=>{preview=undefined;confirmed=false;}}><option value="targeted">Только выбранный источник или тема</option><option value="expanded">Расширенный — связанные источники</option></select></label>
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
          <button class="quiet strong analysis-continue" disabled={busy}>Проверить контекст</button>
        </form>
      {/if}
    {/if}
  </section>
  {/if}
  {#if data.tab==='run' && preview}<section class="library-block analysis-review">
    <h2>Контекст для передачи</h2>
    <button class="back" type="button" disabled={busy} onclick={()=>{preview=undefined;staged=undefined;confirmed=false;}}><Icon name="back" size={17}/>Изменить выбор</button>
    {#if data.controlled}<p class="task-meta">Доступно сегодня: {data.controlled.dailyRemaining.toFixed(2)} ₽ · остаток испытания: {data.controlled.trialRemaining.toFixed(2)} ₽. Это ограничения бюджета, не оценка стоимости анализа.</p>{/if}
    <p>{preview.fragments.length} фрагментов для передачи</p>
    {#if preview.packetized}<p class="task-meta">Извлечение по {preview.fragments.length} фрагментам. При достижении бюджета потребуется ручное продолжение.</p>{/if}
    {#if preview.privacyExcluded}<p class="task-meta">Некоторые сведения исключены правилами приватности.</p>{/if}
    {#if preview.truncated}<p class="task-meta">Контекст неполон: часть сведений не включена.</p>{/if}
    {#if staged?.question}<p><strong>Вопрос</strong> · {staged.question}</p>{/if}
    {#each preview.fragments as fragment (fragment.key)}
      <details class="vector-card vector-disclosure analysis-fragment"><summary><strong>{fragment.title || 'Без заголовка'}</strong> · {fragment.key}</summary>
        <small>{privacyLabels[fragment.mode]}{fragment.when ? ' · '+date(fragment.when):''}</small>
        {#if fragment.reason}<small>{fragment.reason}</small>{/if}
        {#if fragment.content}<p class="vector-summary">{fragment.content}</p>{/if}
        {#each fragment.events as event}<small>{event}</small>{/each}
      </details>
    {/each}
    <label class="vector-consent"><input type="checkbox" bind:checked={confirmed} /> Передать показанные сведения провайдеру для этого анализа</label>
    <button class="quiet strong analysis-continue" disabled={busy || !confirmed || !data.available || !data.settings.external} onclick={launch}>{data.controlled?'Добавить в очередь':'Запустить анализ'}</button>
  </section>{/if}
{:else}
  {#if data.tab==='new'}
    {#each data.questions as item (String(item.id))}
      {@const id = String(item.id)}
      <article class="vector-card vector-editorial">
        <small class="vector-question-label">Нужен твой ответ</small><h3>{item.prompt}</h3><p>{item.reason}</p>
        <details class="vector-disclosure"><summary class="vector-answer">Ответить</summary>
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
  {#if !data.feed.items.length}<p class="library-empty">{data.tab==='profiles'?'Профилей пока нет.':data.tab==='directions'?'Ориентиров пока нет.':data.tab==='new'?'Новых открытий пока нет.':'Здесь пока нет аналитических результатов.'}</p>{/if}
  {#each data.feed.items as item (item.id)}
    {@const level=item.payload.importance ?? 'ordinary'}
    <article class="edition-story" data-importance={level}>
      <a href={'/vector/item/'+item.id}>
        <p class="task-meta">{kindLabels[item.kind]} · <time datetime={new Date(item.updated_at).toISOString()}>{date(item.updated_at)}</time>
           · {importance[level]} важность</p>
        <h3>{item.title}</h3>
        {#if item.payload.subject}<p class="edition-subject">{item.payload.subject}</p>{/if}
        {#if item.payload.summary}<p>{item.payload.summary}</p>{/if}
        {#if item.payload.significance}<p class="edition-significance">{item.payload.significance}</p>{/if}
        {#if data.tab==='history' && !item.edition}<small>Предыдущая редакция</small>{/if}
        {#if item.sourceCount && !item.unavailable && !item.scrubbed}<small>Источники · {item.sourceCount}</small>{/if}
      </a>
    </article>
  {/each}
  <nav class="library-utilities" aria-label="Страницы Вектора">
    {#if data.page>1}<a class="quiet" href={'?tab='+data.tab+'&p='+(data.page-1)}>Назад</a>{/if}
    {#if data.feed.more}<a class="quiet" href={'?tab='+data.tab+'&p='+(data.page+1)}>Дальше</a>{/if}
  </nav>
{/if}

<style>
.edition-status{margin-block:.8rem 1.4rem}.edition-status>div{display:flex;align-items:center;justify-content:space-between;gap:1rem}
.edition-status progress{display:block;width:100%;height:.2rem;accent-color:#aaa}
.edition-story{margin-block:1rem;border-top:1px solid #292929;border-inline-start:1px solid transparent}
.edition-story[data-importance=elevated]{border-inline-start-color:#b28e56}
.edition-story[data-importance=critical]{border-inline-start-color:#af6666}
.edition-story>a{display:block;padding:1rem .75rem;text-decoration:none;color:inherit;overflow-wrap:anywhere}
.edition-story h3{text-transform:none;font-size:clamp(1.25rem,5.3vw,1.85rem);line-height:1.13;margin:.55rem 0}
.edition-story p{margin-block:.55rem}.edition-story small{color:#aaa}.edition-subject{font-weight:650}.edition-significance{color:#bbb}
@media(prefers-reduced-motion:reduce){progress:indeterminate{visibility:hidden}}

.vector-primary-nav{display:flex;align-items:baseline;gap:24px;margin:0 0 24px;min-height:48px}
.vector-primary-nav a{display:flex;align-items:center;min-height:48px;color:#888;font-size:1.15rem;font-weight:550}
.vector-primary-nav a[aria-current=page]{color:#fff;font-size:1.75rem;font-weight:680;letter-spacing:-.03em}
.vector-page-title{font-size:clamp(1.65rem,6vw,2.4rem);font-weight:680}
.vector-live{display:flex;align-items:center;gap:14px;padding:18px 0;margin-bottom:20px;color:#BAA578;border-bottom:1px solid #252525}
.vector-live span{display:grid;flex:1;gap:4px;min-width:0}
.vector-live strong{color:#eee;font-size:1rem}
.vector-live small,.vector-question-label{color:#BAA578}
.vector-answer{background:#E7DCC6;color:#17140f;border-radius:999px;min-height:48px;padding:12px 20px;list-style:none;text-align:center;font-weight:650;cursor:pointer}
.vector-answer::-webkit-details-marker{display:none}

.analysis-types{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0}
.analysis-types button{display:flex;align-items:center;gap:12px;min-height:62px;padding:12px;border:1px solid #252525;border-radius:16px;background:#090909;color:#eee;font:inherit;text-align:left}
.analysis-types button:last-child{grid-column:1/-1;min-height:48px}
.analysis-types button[aria-pressed=true]{border-color:#BAA578;color:#E7DCC6}
.analysis-continue{min-height:48px;width:100%;margin-top:12px}
.analysis-review .back{border:0;background:transparent;font:inherit;color:#aaa}
.analysis-fragment summary{cursor:pointer;min-height:44px;align-content:center;overflow-wrap:anywhere}
</style>
