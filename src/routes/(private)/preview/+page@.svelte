<script lang="ts">
  // ГЛАВНАЯ — единственный рабочий вариант.
  // Три слоя: ориентация сверху, Вектор в центре, разделы под большой палец.
  import '../../../lib/design/tokens.css';
  import '../../../lib/design/base.css';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const modules = $derived(data.roots.filter((item) => item.id !== 'vector'));
  const vector = $derived(data.roots.find((item) => item.id === 'vector'));
  const plural = new Intl.PluralRules('ru');
  const count = (n: number | null, forms: [string, string, string]) =>
    n === null ? null : `${n} ${forms[plural.select(n) === 'one' ? 0 : plural.select(n) === 'few' ? 1 : 2]}`;
  // Ноль не показываем: пустой счётчик — шум.
  const shown = (value: string | null, n: number | null) => (n ? value : null);

  const metrics = $derived<Record<string, string | null>>({
    notes: shown(`${count(data.counts.topics, ['тема', 'темы', 'тем'])} · ${count(data.counts.notes, ['запись', 'записи', 'записей'])}`, data.counts.notes),
    tasks: shown(count(data.counts.tasks, ['задача', 'задачи', 'задач']), data.counts.tasks),
    materials: shown(count(data.counts.materials, ['объект', 'объекта', 'объектов']), data.counts.materials)
  });

  const vectorState = $derived((() => {
    if (data.vector.questions > 0) return `Требует ответа · ${data.vector.questions}`;
    if (data.vector.status === 'live') return data.vector.last ? `Активен · ${data.vector.last}` : 'Активен';
    return 'Наблюдение выключено';
  })());
  const attention = $derived(data.vector.questions > 0);

  const today = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date());
  const dayLabel = today.charAt(0).toUpperCase() + today.slice(1);
</script>

<svelte:head><title>INTRA</title></svelte:head>

<div class="ds-root">
  <div class="ds-shell page">
    <!-- Ориентация: где я и как уйти. -->
    <header class="head">
      <span class="date">{dayLabel}</span>
      <div class="head-tools">
        <a class="tool" href="/search" aria-label="Поиск"><Icon name="search" size={18} /><span>Поиск</span></a>
        <button class="tool" type="button" aria-label="Меню"><Icon name="menu" size={18} /><span>Меню</span></button>
      </div>
    </header>

    <h1 class="mark">INTRA</h1>

    <!-- Центр: Вектор. Он и есть продукт, поэтому занимает рабочее поле. -->
    <div class="middle">
      {#if vector}
        <a class="vector" class:claim={attention} href={vector.href} aria-label="Вектор">
          <span class="vector-head">
            <span class="vector-name">Вектор</span>
            <span class="vector-state">
              <span class="dot" class:on={attention} aria-hidden="true"></span>
              {vectorState}
            </span>
          </span>

          {#if data.vector.thought}
            <span class="vector-thought">
              <span class="vector-kind">
                {data.vector.thought.kind}{#if data.vector.thought.at} · {data.vector.thought.at}{/if}
              </span>
              <span class="vector-title">{data.vector.thought.title}</span>
              {#if data.vector.thought.summary}<span class="vector-text">{data.vector.thought.summary}</span>{/if}
            </span>
          {:else}
            <span class="vector-thought is-empty">
              <span class="vector-text">
                {data.vector.status === 'live'
                  ? 'Связывает записи и ищет закономерности. Первые выводы появятся здесь.'
                  : 'Включите наблюдение — Вектор начнёт читать записи и покажет здесь первые выводы.'}
              </span>
            </span>
          {/if}

          <span class="vector-foot">
            <span>{data.vector.total > 0 ? count(data.vector.total, ['мысль', 'мысли', 'мыслей']) : 'Пока пусто'}</span>
            <span class="vector-open">Открыть →</span>
          </span>
        </a>
      {/if}
    </div>

    <!-- Разделы: крупные строки в зоне большого пальца, наполнение честное. -->
    <nav class="dock" aria-label="Разделы">
      {#each modules as item, i (item.id)}
        <a class="dock-item" href={item.href}>
          <span class="dock-num">{String(i + 1).padStart(2, '0')}</span>
          <span class="dock-icon"><Icon name={item.icon} size={20} /></span>
          <span class="dock-name">{item.name}</span>
          <span class="dock-meta">{metrics[item.id] ?? ''}</span>
          <span class="dock-go" aria-hidden="true">→</span>
        </a>
      {/each}
    </nav>
  </div>
</div>

<style>
  .page {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    padding-block: var(--space-3) max(var(--space-3), env(safe-area-inset-bottom));
  }

  /* Верх: дата и инструменты. Мелко и без конкуренции со знаком. */
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 44px;
  }
  .date {
    font-size: var(--text-micro);
    letter-spacing: 0.02em;
    color: var(--ink-4);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .head-tools { display: flex; gap: var(--space-2); flex: none; }
  .tool {
    display: inline-flex; align-items: center; gap: 6px;
    min-height: 36px; padding: 0 10px;
    border: 1px solid var(--line-hair); border-radius: var(--radius-pill);
    background: transparent; color: var(--ink-3); font: inherit; font-size: var(--text-micro);
    text-decoration: none; cursor: pointer;
    transition: color var(--dur-fast) var(--ease), border-color var(--dur-fast) var(--ease);
  }
  .tool:hover { color: var(--ink-1); border-color: var(--line-strong); }

  /* Знак: крупно, но не на весь экран — он не должен спорить с Вектором. */
  .mark {
    margin: clamp(var(--space-4), 5svh, var(--space-6)) 0 0;
    font-size: clamp(3rem, 17vw, 5.6rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.86;
    color: var(--ink-1);
  }

  /* Середина: Вектор по центру свободного поля. Воздух делится поровну. */
  .middle {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 0;
    padding-block: clamp(var(--space-4), 4svh, var(--space-6));
  }

  .vector {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-5);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: var(--surface-1);
    text-decoration: none;
    transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
  }
  .vector.claim {
    border-color: #6a6a6a;
    background: #131313;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09), inset 0 0 0 1px rgb(255 255 255 / 0.04);
  }

  .vector-head { display: grid; gap: var(--space-2); }
  .vector-name {
    font-size: clamp(1.6rem, 7.5vw, 2.1rem);
    font-weight: 650;
    letter-spacing: -0.035em;
    line-height: 1;
    color: var(--ink-1);
  }
  .vector-state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-small);
    color: var(--ink-3);
  }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); flex: none; }
  .dot.on { background: #e6e6e6; box-shadow: 0 0 0 3px rgb(255 255 255 / 0.1); }
  .vector.claim .vector-state { color: var(--ink-1); }

  /* Мысль Вектора: тип, заголовок, суть. Это и есть ценность блока. */
  .vector-thought {
    display: grid;
    gap: var(--space-2);
    padding-top: var(--space-4);
    border-top: 1px solid var(--line-hair);
  }
  .vector-kind {
    font-size: var(--text-micro);
    letter-spacing: var(--track-label);
    text-transform: uppercase;
    color: var(--ink-4);
  }
  .vector-title {
    font-size: var(--text-body);
    font-weight: 550;
    line-height: 1.3;
    color: var(--ink-1);
    overflow-wrap: anywhere;
  }
  .vector-text {
    font-size: var(--text-small);
    line-height: 1.5;
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .vector-foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--line-hair);
    font-size: var(--text-micro);
    color: var(--ink-4);
  }
  .vector-open { color: var(--ink-2); transition: color var(--dur-fast) var(--ease); }
  .vector:hover .vector-open { color: var(--ink-1); }

  /* Разделы: индекс крупными строками. Каждая строка — цель под палец. */
  .dock { display: grid; border-top: 1px solid var(--line); }
  .dock-item {
    display: grid;
    grid-template-columns: 26px 24px minmax(0, 1fr) auto 16px;
    align-items: center;
    gap: var(--space-3);
    min-height: 60px;
    padding-block: var(--space-3);
    border-bottom: 1px solid var(--line-hair);
    text-decoration: none;
    transition: color var(--dur-fast) var(--ease);
  }
  .dock-item:last-child { border-bottom: 0; }
  .dock-num { font-size: var(--text-micro); color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .dock-icon { color: var(--ink-4); display: grid; place-items: center; transition: color var(--dur-fast) var(--ease); }
  .dock-name {
    min-width: 0;
    font-size: 1.125rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--ink-1);
    overflow-wrap: anywhere;
  }
  .dock-meta { font-size: var(--text-micro); color: var(--ink-4); white-space: nowrap; }
  .dock-go { color: var(--ink-4); transition: transform var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease); }
  .dock-item:hover .dock-icon, .dock-item:hover .dock-go { color: var(--ink-1); }
  .dock-item:hover .dock-go { transform: translateX(2px); }

  /* Низкие экраны: ужимаем знак и строки, чтобы всё помещалось без прокрутки. */
  @media (max-height: 780px) {
    .mark { margin-top: var(--space-3); font-size: clamp(2.6rem, 14vw, 4.2rem); }
    .middle { padding-block: var(--space-3); }
    .vector { padding: var(--space-4); gap: var(--space-3); }
    .vector-name { font-size: clamp(1.4rem, 6.5vw, 1.8rem); }
    .vector-thought { padding-top: var(--space-3); }
    .dock-item { min-height: 54px; padding-block: var(--space-2); }
    .dock-icon { display: none; }
    .dock-item { grid-template-columns: 26px minmax(0, 1fr) auto 16px; }
  }
</style>
