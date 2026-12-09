<script lang="ts">
  // ВАРИАНТ A — «Индекс».
  // Вектор — ядро и подсвечивается только при реальном сигнале.
  // Значок убран: состояние показывает точка рядом со статусом.
  import '../../../lib/design/tokens.css';
  import '../../../lib/design/base.css';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const modules = $derived(data.roots.filter((item) => item.id !== 'vector'));
  const vector = $derived(data.roots.find((item) => item.id === 'vector'));
  const plural = new Intl.PluralRules('ru');
  const count = (n: number | null, forms: [string, string, string]) =>
    n === null ? '—' : `${n} ${forms[plural.select(n) === 'one' ? 0 : plural.select(n) === 'few' ? 1 : 2]}`;

  const metrics = $derived<Record<string, string>>({
    notes: `${count(data.counts.topics, ['тема', 'темы', 'тем'])} / ${count(data.counts.notes, ['запись', 'записи', 'записей'])}`,
    tasks: count(data.counts.tasks, ['задача', 'задачи', 'задач']),
    materials: count(data.counts.materials, ['объект', 'объекта', 'объектов'])
  });

  const vectorState = $derived((() => {
    if (data.vector.questions > 0) return `Требует ответа · ${data.vector.questions}`;
    if (data.vector.status === 'live') return data.vector.last ? `Активен · ${data.vector.last}` : 'Активен';
    return 'Пауза';
  })());
  const attention = $derived(data.vector.questions > 0);

  const today = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
</script>

<svelte:head><title>INTRA · Вариант A</title></svelte:head>

<div class="ds-root variant-a">
  <div class="ds-shell frame">
    <header class="head">
      <div class="head-row">
        <span class="ds-label today">{today}</span>
        <div class="head-tools">
          <a class="tool" href="/search" aria-label="Поиск"><Icon name="search" size={18} /><span>Поиск</span></a>
          <button class="tool" type="button" aria-label="Меню"><Icon name="menu" size={18} /><span>Меню</span></button>
        </div>
      </div>
      <h1 class="masthead">INTRA</h1>
    </header>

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
  </div>
</div>

<style>
  .frame {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    padding-block: var(--space-3) max(var(--space-5), env(safe-area-inset-bottom));
  }

  .head-row { display: flex; align-items: center; justify-content: space-between; height: 52px; }
  .today { text-transform: capitalize; }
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
    margin: clamp(var(--space-4), 4svh, var(--space-6)) 0 clamp(var(--space-5), 6svh, var(--space-7));
    font-size: clamp(3.4rem, 20vw, 7rem);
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
    margin-bottom: var(--space-4);
    padding: var(--space-5) var(--space-4);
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
    font-size: clamp(1.9rem, 9vw, 2.7rem);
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

  .index { display: grid; flex: 1; grid-auto-rows: 1fr; }
  .item {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr) auto 20px;
    align-items: center;
    gap: var(--space-3);
    min-height: 64px;
    padding-block: var(--space-4);
    border-top: 1px solid var(--line-hair);
    text-decoration: none;
    color: var(--ink-2);
  }
  .item:last-child { border-bottom: 1px solid var(--line-hair); }
  .num { font-size: var(--text-micro); color: var(--ink-4); font-variant-numeric: tabular-nums; }
  .name {
    min-width: 0;
    font-size: clamp(1.3rem, 6.4vw, 2rem);
    font-weight: 600;
    letter-spacing: -0.03em;
    color: var(--ink-1);
    line-height: 1.05;
    overflow-wrap: anywhere;
  }
  .meta { font-size: var(--text-micro); color: var(--ink-4); text-align: right; white-space: nowrap; }
  .go { color: var(--ink-4); justify-self: end; transition: transform var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease); }
  .item:hover .go { color: var(--ink-1); transform: translateX(2px); }
</style>
