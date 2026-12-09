<script lang="ts">
  // ВАРИАНТ A — «Горизонт».
  // Типографика как сцена, один световой мотив, три уровня глубины.
  // Без цвета, без карточек с рамками и тенями.
  import '../../../lib/design/tokens.css';
  import '../../../lib/design/base.css';
  import Horizon from '../../../lib/design/Horizon.svelte';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const modules = $derived(data.roots.filter((item) => item.id !== 'vector'));
  const vector = $derived(data.roots.find((item) => item.id === 'vector'));
  const plural = new Intl.PluralRules('ru');
  const count = (n: number | null, forms: [string, string, string]) =>
    n === null ? '—' : `${n} ${forms[plural.select(n) === 'one' ? 0 : plural.select(n) === 'few' ? 1 : 2]}`;

  const metrics = $derived<Record<string, () => string>>({
    notes: () => `${count(data.counts.topics, ['тема', 'темы', 'тем'])} · ${count(data.counts.notes, ['запись', 'записи', 'записей'])}`,
    tasks: () => count(data.counts.tasks, ['задача', 'задачи', 'задач']),
    materials: () => count(data.counts.materials, ['объект', 'объекта', 'объектов'])
  });
</script>

<svelte:head><title>INTRA · Вариант A</title></svelte:head>

<div class="ds-root variant-a">
  <div class="ds-shell frame">
    <header class="bar">
      <span class="ds-label">Личное пространство</span>
      <button class="ds-icon-button" type="button" aria-label="Меню"><Icon name="menu" size={20} /></button>
    </header>

    <section class="stage">
      <h1 class="ds-wordmark">INTRA</h1>
      <Horizon width={360} intensity={0.42} />
    </section>

    <nav class="modules" aria-label="Разделы">
      {#each modules as item (item.id)}
        <a class="row" href={item.href}>
          <span class="row-icon"><Icon name={item.icon === 'layers' ? 'notes' : item.icon} size={20} /></span>
          <span class="row-name">{item.name}</span>
          <span class="row-metric">{metrics[item.id]?.() ?? ''}</span>
          <Icon name="chevron" size={16} />
        </a>
      {/each}
    </nav>

    {#if vector}
      <a class="vector" href={vector.href}>
        <span class="vector-main">
          <span class="ds-label">Вектор</span>
          <span class="vector-status">{data.vectorAttention ? 'Требует внимания' : 'Нет сигналов'}</span>
        </span>
        <span class="vector-dot" class:attention={data.vectorAttention} aria-hidden="true"></span>
      </a>
    {/if}
  </div>
</div>

<style>
  .frame {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    padding-bottom: max(var(--space-5), env(safe-area-inset-bottom));
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 64px;
  }
  .stage {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: clamp(var(--space-5), 6svh, var(--space-6));
    min-height: clamp(220px, 34svh, 340px);
    padding-block: clamp(var(--space-5), 5svh, var(--space-7));
  }

  .modules { display: grid; }

  .row {
    display: grid;
    grid-template-columns: 28px 1fr auto 16px;
    align-items: center;
    gap: var(--space-3);
    min-height: 68px;
    padding-block: var(--space-2);
    border-top: 1px solid var(--line-hair);
    color: var(--ink-2);
    text-decoration: none;
    transition: color var(--dur-fast) var(--ease);
  }
  .row:last-of-type { border-bottom: 1px solid var(--line-hair); }
  .row:hover { color: var(--ink-1); }
  .row-icon { color: var(--ink-4); display: grid; place-items: center; }
  .row:hover .row-icon { color: var(--ink-2); }
  .row-name { font-size: 1.0625rem; font-weight: 550; letter-spacing: -0.01em; color: var(--ink-1); }
  .row-metric { font-size: var(--text-small); color: var(--ink-4); }

  .vector {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: var(--space-5);
    padding: var(--space-4);
    border: 1px solid var(--line-hair);
    border-radius: var(--radius-m);
    background: var(--surface-1);
    text-decoration: none;
  }
  .vector-main { display: grid; gap: 4px; }
  .vector-status { font-size: var(--text-body); color: var(--ink-2); }
  .vector-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-4); }
  .vector-dot.attention { background: var(--signal); }
</style>
