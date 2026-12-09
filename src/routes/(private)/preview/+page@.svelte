<script lang="ts">
  // ВАРИАНТ A — «Индекс».
  // Вектор — ядро и подсвечивается только при реальном сигнале.
  // Внизу — «Сейчас»: часы и ближайшее из календаря. Не декор, а постоянная польза.
  import '../../../lib/design/tokens.css';
  import '../../../lib/design/base.css';
  import Icon from '../../../lib/components/Icon.svelte';
  import { onMount, untrack } from 'svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const modules = $derived(data.roots.filter((item) => item.id !== 'vector'));
  const vector = $derived(data.roots.find((item) => item.id === 'vector'));
  const plural = new Intl.PluralRules('ru');
  const count = (n: number | null, forms: [string, string, string]) =>
    n === null ? null : `${n} ${forms[plural.select(n) === 'one' ? 0 : plural.select(n) === 'few' ? 1 : 2]}`;
  // Ноль не показываем: пустой счётчик — шум, а не информация.
  const shown = (value: string | null, n: number | null) => (n ? value : null);

  const metrics = $derived<Record<string, string | null>>({
    notes: shown(`${count(data.counts.topics, ['тема', 'темы', 'тем'])} · ${count(data.counts.notes, ['запись', 'записи', 'записей'])}`, data.counts.notes),
    tasks: shown(count(data.counts.tasks, ['задача', 'задачи', 'задач']), data.counts.tasks),
    materials: shown(count(data.counts.materials, ['объект', 'объекта', 'объектов']), data.counts.materials)
  });

  const vectorState = $derived((() => {
    if (data.vector.questions > 0) return `Требует ответа · ${data.vector.questions}`;
    if (data.vector.status === 'live') return data.vector.last ? `Активен · ${data.vector.last}` : 'Активен';
    return 'Пауза';
  })());
  const attention = $derived(data.vector.questions > 0);

  // Часы: тикают в часовом поясе задач, не зависят от машины браузера.
  const zone = $derived(data.agenda.zone);
  let now = $state(untrack(() => data.agenda.now));
  onMount(() => {
    const id = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(id);
  });

  const clock = $derived((() => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      }).formatToParts(now).map(({ type, value }) => [type, value])
    );
    const raw = new Intl.DateTimeFormat('ru-RU', {
      weekday: 'long', day: 'numeric', month: 'long', timeZone: zone
    }).format(now);
    const dayText = raw.charAt(0).toUpperCase() + raw.slice(1);
    const elapsed = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
    return { hhmm: `${parts.hour}:${parts.minute}`, ss: parts.second, day: dayText, progress: elapsed / 86400 };
  })());
</script>

<svelte:head><title>INTRA · Вариант A</title></svelte:head>

<div class="ds-root variant-a">
  <div class="ds-shell frame">
    <header class="head">
      <div class="head-tools">
        <a class="tool" href="/search" aria-label="Поиск"><Icon name="search" size={18} /><span>Поиск</span></a>
        <button class="tool" type="button" aria-label="Меню"><Icon name="menu" size={18} /><span>Меню</span></button>
      </div>
    </header>

    <h1 class="masthead">INTRA</h1>

    {#if vector}
      <a class="lead" class:claim={attention} href={vector.href} aria-label="Вектор">
        <span class="lead-main">
          <span class="lead-name">Вектор</span>
          <span class="lead-state">
            <span class="dot" class:on={attention} aria-hidden="true"></span>
            {vectorState}
          </span>
        </span>
        <span class="lead-go" aria-hidden="true">→</span>
      </a>
    {/if}

    <nav class="index" aria-label="Разделы">
      {#each modules as item, i (item.id)}
        <a class="item" href={item.href}>
          <span class="num">{String(i + 1).padStart(2, '0')}</span>
          <span class="name">{item.name}</span>
          <span class="meta">{metrics[item.id] ?? ''}</span>
          <span class="go" aria-hidden="true">→</span>
        </a>
      {/each}
    </nav>

    <!-- Часы — «сердцебиение» экрана, занимают среднее поле. -->
    <section class="clock" aria-label="Сейчас">
      <time class="clock-time" datetime={new Date(now).toISOString()}>
        {clock.hhmm}<span class="clock-sec">{clock.ss}</span>
      </time>
      <p class="clock-day">{clock.day}</p>
      <div class="clock-day-bar" aria-hidden="true">
        <span style:width={`${(clock.progress * 100).toFixed(2)}%`}></span>
      </div>
    </section>

    <!-- Нижняя опора: неделя и ближайшее из календаря. -->
    <section class="today" aria-label="Календарь">
      <nav class="week" aria-label="Ближайшая неделя">
        {#each data.agenda.week as day (day.day)}
          <a
            class="day"
            class:on={day.today}
            href={`/tasks?date=${day.day}&mode=day`}
            aria-current={day.today ? 'date' : undefined}
            aria-label={`${day.weekday}, ${day.date}${day.count ? `, задач: ${day.count}` : ''}`}
          >
            <span class="day-name">{day.weekday}</span>
            <span class="day-num">{day.date}</span>
            <span class="day-dot" class:busy={day.count > 0} aria-hidden="true"></span>
          </a>
        {/each}
      </nav>

      {#if data.agenda.overdue > 0}
        <a class="agenda alarm" href="/tasks">
          <span class="agenda-main">
            <span class="agenda-label">Просрочено · {data.agenda.overdue}</span>
            <span class="agenda-title">Открыть календарь</span>
          </span>
          <span class="agenda-go" aria-hidden="true">→</span>
        </a>
      {:else if data.agenda.next}
        <a class="agenda" href={'/tasks/' + data.agenda.next.id}>
          <span class="agenda-main">
            <span class="agenda-label">Далее · {data.agenda.next.when}</span>
            <span class="agenda-title">{data.agenda.next.title}</span>
          </span>
          <span class="agenda-go" aria-hidden="true">→</span>
        </a>
      {:else}
        <a class="agenda quiet" href="/tasks">
          <span class="agenda-main">
            <span class="agenda-label">Календарь</span>
            <span class="agenda-title">Впереди пусто</span>
          </span>
          <span class="agenda-go" aria-hidden="true">→</span>
        </a>
      {/if}
    </section>
  </div>
</div>

<style>
  .frame {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    padding-block: var(--space-3) max(var(--space-4), env(safe-area-inset-bottom));
  }

  .head { display: flex; align-items: center; justify-content: flex-end; height: 52px; }
  .head-tools { display: flex; gap: var(--space-2); }
  .tool {
    display: inline-flex; align-items: center; gap: 6px;
    min-height: 36px; padding: 0 10px;
    border: 1px solid var(--line-hair); border-radius: var(--radius-pill);
    background: transparent; color: var(--ink-3); font: inherit; font-size: var(--text-micro);
    text-decoration: none; cursor: pointer;
    transition: color var(--dur-fast) var(--ease), border-color var(--dur-fast) var(--ease);
  }
  .tool:hover { color: var(--ink-1); border-color: var(--line-strong); }

  .masthead {
    margin: clamp(var(--space-4), 4svh, var(--space-5)) 0 clamp(var(--space-4), 5svh, var(--space-6));
    font-size: clamp(3.2rem, 19vw, 6.4rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.88;
    color: var(--ink-1);
  }

  /* Вектор — ядро. В покое строгий, при сигнале — светлая рамка. */
  .lead {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-4) var(--space-4) var(--space-5);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: var(--surface-1);
    text-decoration: none;
    transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .lead.claim {
    border-color: #6a6a6a;
    background: #131313;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09), inset 0 0 0 1px rgb(255 255 255 / 0.04);
  }
  .lead-main { display: grid; gap: var(--space-2); min-width: 0; flex: 1; }
  .lead-name {
    font-size: clamp(1.75rem, 8.2vw, 2.4rem);
    font-weight: 650;
    letter-spacing: -0.04em;
    line-height: 1;
    color: var(--ink-1);
  }
  .lead-state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-small);
    color: var(--ink-3);
  }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); flex: none; }
  .dot.on { background: #e6e6e6; box-shadow: 0 0 0 3px rgb(255 255 255 / 0.1); }
  .lead.claim .lead-state { color: var(--ink-1); }
  .lead-go { font-size: 1.35rem; color: var(--ink-2); flex: none; }
  .lead.claim .lead-go { color: var(--ink-1); }

  /* Индекс: натуральная плотность строк, без растягивания на экран. */
  .index { display: grid; margin-top: var(--space-5); }
  .item {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr) auto 18px;
    align-items: baseline;
    gap: var(--space-3);
    padding-block: var(--space-4);
    border-top: 1px solid var(--line-hair);
    text-decoration: none;
    color: var(--ink-2);
  }
  .item:last-child { border-bottom: 1px solid var(--line-hair); }
  .num { font-size: var(--text-micro); color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .name {
    min-width: 0;
    font-size: clamp(1.25rem, 6vw, 1.7rem);
    font-weight: 600;
    letter-spacing: -0.03em;
    color: var(--ink-1);
    line-height: 1.1;
    overflow-wrap: anywhere;
  }
  .meta { font-size: var(--text-micro); color: var(--ink-4); text-align: right; white-space: nowrap; }
  .go { color: var(--ink-4); justify-self: end; transition: transform var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease); }
  .item:hover .go { color: var(--ink-1); transform: translateX(2px); }

  /* Часы — центральное поле: экран «дышит» временем. */
  .clock {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-block: clamp(var(--space-5), 5svh, var(--space-6));
  }
  .clock-time {
    display: block;
    font-size: clamp(4.2rem, 24vw, 7.5rem);
    font-weight: 750;
    letter-spacing: -0.055em;
    line-height: 0.85;
    color: var(--ink-1);
    font-variant-numeric: tabular-nums;
  }
  .clock-sec {
    margin-left: 0.06em;
    font-size: 0.22em;
    font-weight: 500;
    color: var(--ink-4);
    letter-spacing: 0.02em;
    vertical-align: super;
  }
  .clock-day {
    margin: var(--space-3) 0 var(--space-3);
    font-size: var(--text-small);
    color: var(--ink-3);
    text-transform: capitalize;
    letter-spacing: 0.01em;
  }
  .clock-day-bar { height: 1px; background: var(--line-hair); }
  .clock-day-bar span { display: block; height: 100%; background: var(--ink-4); }

  /* Нижняя опора: неделя и ближайшее, прижаты к низу. */
  .today { flex: none; }

  /* Неделя: семь дней, точка = есть незакрытая задача. */
  .week {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 2px;
    padding-top: var(--space-4);
  }
  .day {
    display: grid;
    justify-items: center;
    gap: 6px;
    padding-block: var(--space-2);
    border-radius: var(--radius-s);
    text-decoration: none;
    color: var(--ink-3);
    transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
  }
  .day:hover { background: var(--surface-1); color: var(--ink-1); }
  .day.on { background: var(--surface-2); color: var(--ink-1); }
  .day-name { font-size: var(--text-micro); letter-spacing: 0.02em; text-transform: capitalize; }
  .day-num { font-size: var(--text-body); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; }
  .day-dot { width: 4px; height: 4px; border-radius: 50%; background: transparent; }
  .day-dot.busy { background: var(--ink-2); }
  .day.on .day-dot.busy { background: var(--ink-1); }

  .agenda {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding-block: var(--space-3);
    border-top: 1px solid var(--line-hair);
    text-decoration: none;
  }
  .agenda-main { display: grid; gap: 2px; min-width: 0; }
  .agenda-label { font-size: var(--text-micro); color: var(--ink-4); letter-spacing: 0.02em; }
  .agenda-title {
    font-size: var(--text-body);
    font-weight: 550;
    color: var(--ink-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .agenda.alarm .agenda-label { color: #e6e6e6; }
  .agenda.alarm .agenda-title, .agenda.alarm .agenda-go { color: var(--ink-1); }
  .agenda.quiet .agenda-title { color: var(--ink-4); font-weight: 450; }
  .agenda-go { color: var(--ink-4); flex: none; transition: transform var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease); }
  .agenda:hover .agenda-go { color: var(--ink-1); transform: translateX(2px); }
  .agenda:hover .agenda-title { color: var(--ink-1); }

  /* Низкие экраны: ужимаем ритм, чтобы главная помещалась без прокрутки. */
  @media (max-height: 780px) {
    .masthead {
      font-size: clamp(2.8rem, 15vw, 4.6rem);
      margin-block: var(--space-3) var(--space-4);
    }
    .lead { padding: var(--space-3) var(--space-4); }
    .lead-name { font-size: clamp(1.5rem, 7vw, 1.9rem); }
    .index { margin-top: var(--space-3); }
    .item { padding-block: var(--space-3); }
    .name { font-size: clamp(1.15rem, 5.4vw, 1.4rem); }
    .clock { padding-block: var(--space-4); }
    .clock-time { font-size: clamp(3rem, 17vw, 5rem); }
    .clock-day { margin-block: var(--space-2); }
    .week { padding-top: var(--space-2); }
    .day { padding-block: var(--space-1); gap: 4px; }
  }
</style>
