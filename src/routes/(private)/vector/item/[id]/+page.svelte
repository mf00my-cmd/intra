<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import Icon from '../../../../../lib/components/Icon.svelte';
  import EditionReader from '../../../../../lib/components/EditionReader.svelte';
  import ContextExchange from '../../../../../lib/components/ContextExchange.svelte';
  import Connections from '../../../../../lib/components/Connections.svelte';
  import type { PageProps } from './$types';
  import { vectorAction } from '../../../../../lib/library/vector-client';
  import { feedbackActions, feedbackLabels, kindLabels, originLabels } from '../../../../../lib/library/vector';
  let {data}:PageProps = $props();
  const date = (value:number) => new Date(value).toLocaleString('ru');
  const strength = {tentative:'Предварительная',supported:'Подкреплена источниками',strong:'Сильная по текущим сведениям'};
  const relation = {unknown:'Характер связи не установлен',correlation:'Корреляция',causation:'Предполагаемая причинная связь',coincidence:'Возможное совпадение'};
  const targetLabels = {entry:'Заметка',task:'Задача без срока',material:'Материал-ссылка',direction:'Ориентир'};
  const evidenceLabels = {basis:'Основание',support:'Подтверждающее сведение',against:'Противоречащее сведение'};
  const profileTypes:Record<string,string> = {person:'Человек',project:'Проект',event:'Событие',concept:'Концепция',question:'Вопрос',other:'Другой объект'};
  let error = $state('');
  let busy = $state(false);
  let title = $state('');
  let summary = $state('');
  let profileType = $state('');
  let target = $state('');
  let newName = $state('');
  let linkSelection = $state<string[]>([]);
  let destination = $state<keyof typeof targetLabels>('entry');
  let confirmed = $state(false);
  let mergeConfirmed = $state(false);
  let splitConfirmed = $state(false);
  $effect(() => {
    title = data.item.title;
    summary = data.payload.summary ?? '';
    profileType = data.payload.profileType ?? 'other';
  });
  async function send(command:Record<string,unknown>,navigate=false) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      const response = await vectorAction<{href?:string;id?:string}>(command);
      if (navigate && (response.href || response.id)) await goto(response.href ?? '/vector/item/'+response.id);
      else await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
  const quality={useful:'Полезно',obvious:'Очевидно',incorrect:'Ошибочно',timely:'Вовремя',late:'Поздно',missed:'Упущена возможность',insightful:'Расширило понимание'};
  const groups = [
    ['Наблюдения',['observation','claim']],['Гипотезы',['hypothesis','forecast']],
    ['Динамика',['change','pattern','event']],['Противоречия',['contradiction']],['Выводы',['conclusion','risk','opportunity','connection']]
  ] as const;
  const statusLabels:Record<string,string> = {...feedbackLabels,merge:'Объединён профиль',split:'Разделён профиль'};
</script>

<svelte:head><title>INTRA · {data.item.title}</title></svelte:head>
{#if data.item.origin==='ai'}<EditionReader {data} />{:else}
<a class="back" href={data.item.kind==='profile'?'/vector?tab=profiles':data.item.kind==='direction'?'/vector?tab=directions':'/vector'}><Icon name="back" size={18} />Вектор</a>
<div class="vector-header library-heading">
  <h1>{data.payload.title ?? data.item.title}</h1>
  {#if !data.item.merged_into}<Connections object={{kind:'vector',id:data.item.id}} text />{/if}
</div>
<p class="task-meta">{kindLabels[data.item.kind]}{data.item.kind==='profile' && data.payload.profileType?' · '+(profileTypes[data.payload.profileType] ?? data.payload.profileType):''}
  · Создано владельцем</p>
{#if data.item.merged_into}<a class="quiet" href={'/vector/item/'+data.item.merged_into}>Открыть объединённый профиль</a>{/if}
{#if error}<p role="alert" class="library-alert">{error}</p>{/if}
{#if data.unavailable || data.scrubbed}
  <p class="library-empty">{data.scrubbed?'Текст снят после окончательного удаления источника. История событий сохранена.':'Источник недоступен. Содержимое временно скрыто.'}</p>
{:else}
  {#if data.item.review || data.changed}<p class="task-meta">Нужен пересмотр: состояние источников изменилось.</p>{/if}
  {#if data.payload.truncated}<p class="task-meta">Анализ использовал неполный контекст.</p>{/if}
  {#if data.payload.revisionReason}<p class="task-meta">Что изменилось · {data.payload.revisionReason}</p>{/if}
  <div class="library-utilities"><a class="quiet" href={'/vector/research?item='+data.item.id}>Углубить</a>
    {#if data.item.kind==='profile'}<a class="quiet" href={'/vector/research?item='+data.item.id}>Исследования профиля</a>{/if}</div>
  <ContextExchange kind="vector" id={data.item.id} />
  {#if data.payload.origin}<p class="task-meta">Характер сведения · {originLabels[data.payload.origin]}</p>{/if}
  {#if data.payload.occurred}<p class="task-meta">Время события · {data.payload.occurred}</p>{/if}
  <section class="library-block"><h2>{data.item.kind==='profile'?'Общая картина':'Содержание'}</h2>
    {#if data.payload.narrative || data.payload.summary}<p class="vector-summary">{data.payload.narrative || data.payload.summary}</p>{:else}<p class="library-empty">Описание пока не добавлено.</p>{/if}
    {#if data.payload.strength}<p>Обоснованность · {strength[data.payload.strength]}</p>{/if}
    {#if data.payload.relation}<p>{relation[data.payload.relation]}</p>{/if}
  </section>
  {#each [['Основания',data.payload.grounds],['Альтернативы',data.payload.alternatives],['Ограничения',data.payload.limitations],['Условия проверки',data.payload.verification],['Горизонт',data.payload.horizon],['Условия реализации',data.payload.conditions]] as [label,value] (label)}
    {#if value}<section class="library-block"><h2>{label}</h2><p class="vector-summary">{value}</p></section>{/if}
  {/each}
  {#if data.payload.scenarios?.length}<details class="library-block"><summary>Сценарии и ранние признаки</summary>
    {#each data.payload.scenarios as scenario}<p>{scenario.path}</p><p class="task-meta">{scenario.signal} · {scenario.window}</p>{/each}
  </details>{/if}
  {#if false}<details class="library-block"><summary>Оценить качество</summary>
    <div class="library-utilities">{#each Object.entries(quality) as [verdict,label]}
      <button class="quiet" aria-pressed={data.ratings.includes(verdict)} disabled={busy || data.ratings.includes(verdict)}
        onclick={()=>send({action:'quality',id:data.item.id,version:data.selected,verdict})}>{label}</button>
    {/each}</div>
  </details>{/if}
  {#if data.evidence.length}
    <section class="library-block"><h2>Источники</h2>
      {#each data.evidence as evidence (evidence.id)}
        <article class="vector-card">
          <small>{evidenceLabels[evidence.role]}{evidence.version?' · версия '+evidence.version:''}</small>
          {#if evidence.href}<a class="back" href={evidence.href}>{evidence.title}</a>{/if}
          {#if evidence.quote}<blockquote>{evidence.quote}</blockquote>{/if}
        </article>
      {/each}
      {#if data.changed || data.item.review}
        {@const source = data.evidence.find((evidence) => evidence.href.startsWith('/entry/'))}
        {#if source}<a class="quiet" href={'/vector?tab=run&kind=entry&source='+source.href.slice('/entry/'.length).split('?')[0]}>Подготовить пересмотр</a>{/if}
      {/if}
    </section>
  {/if}
  {#if data.item.kind==='profile' && !data.item.merged_into}
    {#each groups as [name,kinds] (name)}
      {@const linked = data.profileItems.filter((item) => (kinds as readonly string[]).includes(item.category))}
      <details class="vector-disclosure"><summary>{name} · {linked.length}</summary>
        {#each linked as item (item.kind+item.id+item.relation)}<a class="material-result" href={item.href}>{item.title}</a>
        {:else}<p class="library-empty">Связей в этой группе пока нет.</p>{/each}
      </details>
    {/each}
  {/if}
  {#if data.related.length}<section class="library-block"><h2>Связи</h2>
    {#each data.related as edge (edge.kind+edge.id+edge.relation+edge.direction)}<a href={edge.href} class="material-result">{edge.title}</a>{/each}
  </section>{/if}
  {#if data.item.origin==='owner' && !data.item.merged_into}
    <details class="vector-disclosure"><summary>Редактировать</summary>
      <form class="stack-form" onsubmit={(event) => {
        event.preventDefault();
        void send({action:'save',id:data.item.id,kind:data.item.kind,title,summary,profileType});
      }}>
        <label>Название<input bind:value={title} maxlength="120" required /></label>
        {#if data.item.kind==='profile'}<label>Тип<select bind:value={profileType}>
          {#each Object.entries(profileTypes) as [key,label] (key)}<option value={key}>{label}</option>{/each}
        </select></label>{/if}
        <label>Описание<textarea bind:value={summary} maxlength="8000" rows="3"></textarea></label>
        <button class="quiet" disabled={busy}>Сохранить</button>
      </form>
    </details>
  {/if}
  {#if data.item.kind==='profile' && !data.item.merged_into && data.profiles.some((item) => item.id!==data.item.id)}
    <details class="vector-disclosure"><summary>Объединить профили</summary>
      <form class="stack-form" onsubmit={(event) => {event.preventDefault(); void send({action:'merge',source:data.item.id,target,confirm:mergeConfirmed},true);}}>
        <label>Основной профиль<select bind:value={target} required><option value="">Выберите профиль</option>
          {#each data.profiles.filter((item) => item.id!==data.item.id) as item (item.id)}<option value={item.id}>{item.title}</option>{/each}
        </select></label>
        <label><input type="checkbox" bind:checked={mergeConfirmed} /> Перенести смысловые связи и сохранить прежний профиль в истории</label>
        <button class="quiet" disabled={busy || !mergeConfirmed}>Объединить</button>
      </form>
    </details>
  {/if}
  {#if data.item.kind==='profile' && !data.item.merged_into && data.related.some((edge) => edge.relation==='semantic')}
    <details class="vector-disclosure"><summary>Разделить профиль</summary>
      <form class="stack-form" onsubmit={(event) => {
        event.preventDefault();
        const transfer = data.related.filter((edge) => linkSelection.includes(edge.kind+':'+edge.id)).map(({kind,id}) => ({kind,id}));
        void send({action:'split',source:data.item.id,title:newName,transfer,confirm:splitConfirmed},true);
      }}>
        <label>Название нового профиля<input bind:value={newName} maxlength="120" required /></label>
        {#each data.related.filter((edge) => edge.relation==='semantic') as edge (edge.kind+edge.id)}
          <label><input type="checkbox" value={edge.kind+':'+edge.id} bind:group={linkSelection} /> {edge.title}</label>
        {/each}
        <label><input type="checkbox" bind:checked={splitConfirmed} /> Перенести отмеченные связи в новый профиль</label>
        <button class="quiet" disabled={busy || !splitConfirmed || !linkSelection.length}>Разделить</button>
      </form>
    </details>
  {/if}
  {#if false}
    <section class="library-block"><h2>Действия</h2>
      <div class="library-utilities">
        {#each feedbackActions as action (action)}
          <button class="quiet" disabled={busy || data.item.state===action} onclick={() => send({action:'feedback',id:data.item.id,value:action})}>{feedbackLabels[action]}</button>
        {/each}
      </div>
      {#if data.payload.summary}
        <details class="vector-disclosure"><summary>Сохранить как отдельный объект</summary>
          <form class="stack-form" onsubmit={(event) => {
            event.preventDefault(); if (confirmed) void send({action:'promote',id:data.item.id,destination,confirm:true},true);
          }}>
            <label>Куда<select bind:value={destination}>
              {#each Object.entries(targetLabels) as [key,label] (key)}<option value={key}>{label}</option>{/each}
            </select></label>
            <label><input type="checkbox" bind:checked={confirmed} /> Создать самостоятельную копию вывода с обратной связью</label>
            <button class="quiet" disabled={busy || !confirmed}>Подтвердить</button>
          </form>
        </details>
      {/if}
    </section>
  {/if}
{/if}
<details class="vector-disclosure"><summary>История пересмотров и действий</summary>
  {#each data.assessments as assessment (String(assessment.id))}
    <a class="material-result" href={'/vector/item/'+assessment.item_id+'?version='+assessment.version_id}>
      {assessment.outcome==='supported'?'Подтвердилось':assessment.outcome==='refuted'?'Не подтвердилось':'Смешанные свидетельства'}
      · {date(Number(assessment.at))}
    </a>
  {/each}
  {#each data.versions as version (version.id)}
    <a class="material-result" href={'?version='+version.id} aria-current={data.selected===version.id?'page':undefined}>
      {date(version.at)}{version.scrubbed?' · содержимое снято':''}
    </a>
  {/each}
  {#each data.history as event (event.id)}<p class="task-meta">{date(event.at)} · {statusLabels[event.action] ?? event.action}</p>{/each}
</details>

{/if}
