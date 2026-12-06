<script lang="ts">
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { onMount } from 'svelte';
  import type { PageProps } from './$types';
  import Icon from '../../../lib/components/Icon.svelte';
  import TaskEditor from '../../../lib/components/TaskEditor.svelte';
  import TaskList from '../../../lib/components/TaskList.svelte';
  let { data }: PageProps = $props();
  const views = [['day','День'],['week','Неделя'],['month','Месяц']];
  const weekdays = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const month = new Intl.DateTimeFormat('ru', { month:'long',year:'numeric',timeZone:'UTC' });
  const heading = new Intl.DateTimeFormat('ru', { dateStyle:'full',timeZone:'UTC' });
  const short = new Intl.DateTimeFormat('ru', { month:'long',day:'numeric',timeZone:'UTC' });
  const zones = ['Europe/Moscow','Europe/Kaliningrad','Europe/Samara','Asia/Yekaterinburg','Asia/Novosibirsk',
    'Asia/Irkutsk','Asia/Yakutsk','Asia/Vladivostok','Asia/Kamchatka','UTC'];
  const date = (value: string) => new Date(value + 'T12:00:00Z');
  const href = (value: string, view = data.view) => '?' + new URLSearchParams({date:value,mode:view});
  function groupHref(key: string, index: number) {
    const params = new URLSearchParams(page.url.searchParams.toString());
    params.set(key,String(index));
    return '?' + params;
  }
  onMount(() => {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!data.configured && local) void goto('/tasks?mode=' + data.view + '&tz=' + encodeURIComponent(local), { replaceState:true });
  });
</script>

<svelte:head><title>INTRA · Задачи</title></svelte:head>
<a class="back" href="/"><Icon name="back" size={19} />Главная</a>
<div class="page-heading section-heading library-heading">
  <h1>Задачи</h1><TaskEditor day={data.selected} timezone={data.timezone} />
</div>
<nav class="library-tabs" aria-label="Вид календаря">
  {#each views as [mode,label] (mode)}
    <a aria-current={data.view === mode ? 'page' : undefined} href={href(data.selected,mode)}>{label}</a>
  {/each}
</nav>
<div class="calendar-heading">
  <a class="icon-button" href={href(data.prev)} aria-label="Предыдущий период"><Icon name="back" size={19} /></a>
  <h2>{data.view === 'day' ? short.format(date(data.selected)) : month.format(date(data.selected))}</h2>
  <a class="icon-button icon-next" href={href(data.next)} aria-label="Следующий период"><Icon name="back" size={19} /></a>
</div>
{#if data.view !== 'day'}
  <div class="task-calendar" aria-label="Календарь">
    {#each weekdays as weekday}<span class="weekday">{weekday}</span>{/each}
    {#each data.dates as day (day)}
      <a href={href(day)} aria-current={day === data.selected ? 'date' : undefined}
        aria-label={heading.format(date(day))} class:outside={day.slice(0,7)!==data.selected.slice(0,7)} class:has-tasks={data.indicators.includes(day)}>
        <span>{Number(day.slice(-2))}</span>
      </a>
    {/each}
  </div>
{/if}
<div class="calendar-foot">
  <a class="quiet" href={href(data.today)}>Сегодня</a>
  <details><summary>Часовой пояс</summary>
    <label class="sr-only" for="task-zone">Часовой пояс календаря</label>
    <select id="task-zone" value={data.timezone} onchange={(event) => goto('/tasks' + href(data.selected) + '&tz=' + encodeURIComponent(event.currentTarget.value))}>
      {#each [...new Set([data.timezone,...zones])] as zone (zone)}<option value={zone}>{zone}</option>{/each}
    </select>
  </details>
</div>
<section class="library-block"><h2>{heading.format(date(data.selected))}</h2>
  {#if data.selectedTasks.length}
    <TaskList items={data.selectedTasks} timezone={data.timezone} />
  {:else}<p class="library-empty">На этот день задач нет.</p>{/if}
</section>
{#if data.reminders.length}<section class="library-block"><h2>Напоминания</h2><TaskList items={data.reminders} timezone={data.timezone} /></section>{/if}
{#if data.overdue.length || data.overduePage > 1}
  <section class="library-block"><h2 class="warning-title">Просроченные</h2><TaskList items={data.overdue} timezone={data.timezone} />
    <div class="library-utilities">
      {#if data.overduePage > 1}<a class="quiet" href={groupHref('overdue',data.overduePage - 1)}>Назад</a>{/if}
      {#if data.overdueMore}<a class="quiet" href={groupHref('overdue',data.overduePage + 1)}>Дальше</a>{/if}
    </div>
  </section>
{/if}
{#if data.undated.length || data.undatedPage > 1}
  <section class="library-block"><h2>Без даты</h2><TaskList items={data.undated} timezone={data.timezone} />
    <div class="library-utilities">
      {#if data.undatedPage > 1}<a class="quiet" href={groupHref('undated',data.undatedPage - 1)}>Назад</a>{/if}
      {#if data.undatedMore}<a class="quiet" href={groupHref('undated',data.undatedPage + 1)}>Дальше</a>{/if}
    </div>
  </section>
{/if}
{#if data.legacyNotes}<a class="back" href="/tasks/notes">Записи раздела</a>{/if}
