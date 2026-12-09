<script lang="ts">
  // ВАРИАНТ A — «Горизонт».
  // Вектор — центр композиции: дуга-горизонт это его присутствие.
  // Никаких подзаголовков и сносок. Типографика и свет.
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

  // Статус Вектора: только реальные данные, без выдуманных чисел.
  const vectorState = $derived((() => {
    if (data.vector.questions > 0) return `Вопросы: ${data.vector.questions}`;
    if (data.vector.status === 'live') return data.vector.last ? `Активен · ${data.vector.last}` : 'Активен';
    return 'Пауза';
  })());
</script>

<svelte:head><title>INTRA · Вариант A</title></svelte:head>

<div class="ds-root variant-a">
  <div class="ds-shell frame">
    <header class="bar">
      <button class="ds-icon-button" type="button" aria-label="Меню"><Icon name="menu" size={20} /></button>
      <button class="ds-icon-button" type="button" aria-label="Поиск"><Icon name="search" size={20} /></button>
    </header>

    <section class="stage">
      <h1 class="ds-wordmark">INTRA</h1>
      <Horizon width={360} intensity={0.42} />
    </section>

    <div class="foot">
      {#if vector}
        <a class="vector" href={vector.href} aria-label="Вектор">
          <span class="vector-name">Вектор</span>
          <span class="vector-state" class:attention={data.vector.questions > 0}>{vectorState}</span>
        </a>
      {/if}

      <nav class="modules" aria-label="Разделы">
        {#each modules as item (item.id)}
          <a class="row" href={item.href}>
            <span class="row-icon"><Icon name={item.icon} size={20} /></span>
            <span class="row-name">{item.name}</span>
            <span class="row-metric">{metrics[item.id]?.() ?? ''}</span>
            <Icon name="chevron" size={16} />
          </a>
        {/each}
      </nav>
    </div>
  </div>
</div>

<style>
  .frame {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    padding-bottom: max(var(--space-4), env(safe-area-inset-bottom));
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 56px;
    flex: none;
  }

  /* Бренд и дуга занимают верхнее поле и «дышат» в нём. */
  .stage {
    flex: 1;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: clamp(var(--space-5), 7svh, var(--space-7));
    padding-block: clamp(var(--space-4), 3svh, var(--space-6));
    min-height: 0;
  }

  /* Навигация прижата к низу — плакатная устойчивость. */
  .foot { flex: none; }

  /* Вектор — ведущая строка, не карточка. */
  .vector {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 60px;
    padding-block: var(--space-3);
    border-top: 1px solid var(--line);
    text-decoration: none;
  }
  .vector-name { font-size: 1.3rem; font-weight: 650; letter-spacing: -0.02em; color: var(--ink-1); }
  .vector-state { font-size: var(--text-small); color: var(--ink-4); }
  .vector-state.attention { color: var(--signal); }

  .modules { display: grid; }

  .row {
    display: grid;
    grid-template-columns: 26px 1fr auto 16px;
    align-items: center;
    gap: var(--space-3);
    min-height: 60px;
    padding-block: var(--space-2);
    border-block-start: 1px solid var(--line-hair);
    color: var(--ink-2);
    text-decoration: none;
    transition: color var(--dur-fast) var(--ease);
  }
  .modules .row:first-child { border-block-start: 0; }
  .row:hover { color: var(--ink-1); }
  .row-icon { color: var(--ink-4); display: grid; place-items: center; }
  .row:hover .row-icon { color: var(--ink-2); }
  .row-name { font-size: 1.0625rem; font-weight: 550; letter-spacing: -0.01em; color: var(--ink-1); }
  .row-metric { font-size: var(--text-small); color: var(--ink-4); }
</style>
