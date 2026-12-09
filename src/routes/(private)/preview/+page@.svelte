<script lang="ts">
  // ВАРИАНТ A — «Индекс».
  // Редакционная композиция: крупная наборная шапка, нумерованный индекс разделов.
  // Вектор — ведущий элемент, не приписка. Без дуги, без подписей и лозунгов.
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

  // Статус Вектора: только реальные данные.
  const vectorState = $derived((() => {
    if (data.vector.questions > 0) return `Вопросы: ${data.vector.questions}`;
    if (data.vector.status === 'live') return data.vector.last ? `Активен · ${data.vector.last}` : 'Активен';
    return 'Пауза';
  })());
  const vectorAttention = $derived(data.vector.questions > 0);
</script>

<svelte:head><title>INTRA · Вариант A</title></svelte:head>

<div class="ds-root variant-a">
  <div class="ds-shell frame">
    <header class="head">
      <div class="head-row">
        <span class="ds-label">Индекс</span>
        <div class="head-tools">
          <button class="ds-icon-button" type="button" aria-label="Поиск"><Icon name="search" size={20} /></button>
          <button class="ds-icon-button" type="button" aria-label="Меню"><Icon name="menu" size={20} /></button>
        </div>
      </div>
      <h1 class="masthead">INTRA</h1>
    </header>

    {#if vector}
      <a class="lead" href={vector.href} aria-label="Вектор">
        <span class="lead-sigil" aria-hidden="true"><Icon name="vector" size={30} /></span>
        <span class="lead-main">
          <span class="lead-name">Вектор</span>
          <span class="lead-state" class:attention={vectorAttention}>
            {#if vectorAttention}<span class="dot on" aria-hidden="true"></span>{:else}<span class="dot" aria-hidden="true"></span>{/if}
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
  .head-tools { display: flex; gap: var(--space-1); }

  .masthead {
    margin: clamp(var(--space-4), 4svh, var(--space-6)) 0 clamp(var(--space-5), 6svh, var(--space-7));
    font-size: clamp(3.4rem, 20vw, 7rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.88;
    color: var(--ink-1);
  }

  /* Вектор — ядро: отдельная приподнятая поверхность, крупнее разделов. */
  .lead {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-bottom: var(--space-4);
    padding: var(--space-5) var(--space-4);
    border-radius: var(--radius-m);
    background: var(--surface-1);
    text-decoration: none;
  }
  .lead-sigil { color: var(--ink-2); flex: none; display: grid; place-items: center; }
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
  .lead-state.attention { color: var(--signal); }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); flex: none; }
  .dot.on { background: var(--signal); }
  .lead-go { font-size: 1.35rem; color: var(--ink-2); flex: none; }

  .index { display: grid; }
  .item {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr) auto 20px;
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
