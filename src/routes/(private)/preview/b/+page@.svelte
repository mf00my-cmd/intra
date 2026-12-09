<script lang="ts">
  // ВАРИАНТ B — «Редакция».
  // Другая композиция на тех же принципах: крупная наборная шапка,
  // плотный индекс разделов, Вектор как строка-подпись. Без цвета.
  import '../../../../lib/design/tokens.css';
  import '../../../../lib/design/base.css';
  import Icon from '../../../../lib/components/Icon.svelte';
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
</script>

<svelte:head><title>INTRA · Вариант B</title></svelte:head>

<div class="ds-root variant-b">
  <div class="ds-shell frame">
    <header class="head">
      <div class="head-row">
        <span class="ds-label">Индекс</span>
        <button class="ds-icon-button" type="button" aria-label="Меню"><Icon name="menu" size={20} /></button>
      </div>
      <h1 class="masthead">INTRA</h1>
      <p class="manifesto">Пространство для наблюдения, знания и действия. Один владелец, одна линия времени.</p>
    </header>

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

    {#if vector}
      <a class="vector-line" href={vector.href}>
        <span class="dot" class:on={data.vectorAttention} aria-hidden="true"></span>
        <span class="vector-name">Вектор</span>
        <span class="vector-state">{data.vectorAttention ? 'требует внимания' : 'без новых сигналов'}</span>
        <span class="go" aria-hidden="true">→</span>
      </a>
    {/if}

    <footer class="foot">
      <span class="rule"></span>
      <span class="ds-label">Наблюдение · Информация · Знание · Анализ · Решение · Действие</span>
    </footer>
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
  .masthead {
    margin: clamp(var(--space-4), 4svh, var(--space-6)) 0 var(--space-3);
    font-size: clamp(3.4rem, 20vw, 7rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.9;
    color: var(--ink-1);
    padding-left: 0;
  }
  .manifesto {
    margin: 0 0 clamp(var(--space-6), 8svh, var(--space-8));
    max-width: 34ch;
    font-size: var(--text-small);
    line-height: 1.55;
    color: var(--ink-3);
  }

  .index { display: grid; border-bottom: 1px solid var(--line-hair); }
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

  .vector-line {
    display: grid;
    grid-template-columns: 6px auto 1fr 22px;
    align-items: center;
    gap: var(--space-3);
    margin-top: var(--space-6);
    padding-block: var(--space-3);
    text-decoration: none;
    color: var(--ink-3);
  }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); }
  .dot.on { background: var(--signal); }
  .vector-name { font-size: var(--text-body); font-weight: 600; color: var(--ink-1); }
  .vector-state { font-size: var(--text-small); color: var(--ink-3); }

  .foot { margin-top: auto; padding-top: var(--space-6); display: grid; gap: var(--space-3); }
  .rule { height: 1px; background: var(--line-hair); }
</style>
