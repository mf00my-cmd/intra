<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { change } from '../../../lib/library/client';
  import { sectionIcons, sectionName, sectionPath } from '../../../lib/library/model';
  import type { Section } from '../../../lib/library/model';
  import Icon from '../../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  let selected = $state('');
  let name = $state('');
  let icon = $state('other');
  let parent = $state('');
  let error = $state('');
  let busy = $state(false);
  let deleting = $state(false);
  let collapsed = $state<string[]>([]);
  let roots = $derived(data.sections.filter((section) => section.parent_id === null));
  let byParent = $derived(data.sections.reduce((map, section) => {
    const siblings = map.get(section.parent_id) ?? [];
    siblings.push(section);
    map.set(section.parent_id, siblings);
    return map;
  }, new Map<string | null, Section[]>()));

  $effect(() => {
    selected = '';
    name = '';
    icon = 'other';
    parent = data.sections.some((section) => section.id === data.parent) ? data.parent : '';
  });

  function select(section?: Section) {
    selected = section?.id ?? '';
    name = section?.name ?? '';
    icon = section?.icon ?? 'other';
    parent = section ? section.parent_id ?? '' : data.parent;
    error = '';
    deleting = false;
  }

  async function submit(command: Record<string, unknown>, reset = false) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await change(command);
      if (reset) select();
      await invalidateAll();
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }

  function isDescendant(section: Section) {
    let candidate: Section | undefined = section;
    while (candidate) {
      if (candidate.id === selected) return true;
      candidate = data.sections.find(({ id }) => id === candidate?.parent_id);
    }
    return false;
  }

  function toggle(id: string) {
    collapsed = collapsed.includes(id) ? collapsed.filter((item) => item !== id) : [...collapsed, id];
  }
</script>

<svelte:head><title>INTRA · Управление разделами</title></svelte:head>
<a class="back" href={data.parent ? '/' + data.parent : '/'}><Icon name="back" size={19} />Назад</a>
<div class="page-heading section-heading"><h1>Управление разделами</h1></div>

<section class="library-block section-form" aria-label="Редактор раздела">
  <div class="library-heading">
    <h2>{selected ? 'Изменить раздел' : 'Новый раздел'}</h2>
    {#if selected}<button type="button" class="quiet" onclick={() => select()}>Новый раздел</button>{/if}
  </div>
  <form class="stack-form" onsubmit={(event) => {
    event.preventDefault();
    void submit({ action: 'section', id: selected || undefined, name, icon, parent: parent || null }, true);
  }}>
    <label>Название <input required maxlength="80" bind:value={name} /></label>
    <div class="form-pair">
      <label>Расположение
        <select bind:value={parent}>
          <option value="">Главная</option>
          {#each data.sections.filter((section) => !isDescendant(section)) as section (section.id)}
            <option value={section.id}>{sectionName(section, data.sections)}</option>
          {/each}
        </select>
      </label>
      <label>Иконка
        <select bind:value={icon}>
          {#each sectionIcons as [id, label]}<option value={id}>{label}</option>{/each}
        </select>
      </label>
    </div>
    <div class="library-utilities">
      <button class="quiet strong" disabled={busy}>{selected ? 'Сохранить раздел' : 'Создать раздел'}</button>
      {#if selected}
        <button type="button" class="quiet" onclick={() => deleting = !deleting}>Удалить раздел</button>
      {/if}
    </div>
  </form>
  {#if deleting}
    <div class="confirm-box">
      <p>Пустой раздел будет удалён. Сначала переместите его записи и подразделы.</p>
      <button class="quiet strong" type="button" disabled={busy}
        onclick={() => submit({ action: 'sectionDelete', id: selected }, true)}>Подтвердить удаление раздела</button>
    </div>
  {/if}
  {#if error}<p class="library-alert" role="alert">{error}</p>{/if}
</section>

{#snippet tree(items: Section[], depth: number)}
  <ul class="section-tree">
    {#each items as item, index (item.id)}
      {@const children = byParent.get(item.id) ?? []}
      <li>
        <div class="tree-row" style:--depth={Math.min(depth, 4)}>
          {#if children.length}
            <button type="button" class="tree-toggle quiet" aria-expanded={!collapsed.includes(item.id)}
              aria-label={collapsed.includes(item.id) ? 'Развернуть ' + item.name : 'Свернуть ' + item.name}
              onclick={() => toggle(item.id)}>{collapsed.includes(item.id) ? '＋' : '−'}</button>
          {:else}<span class="tree-spacer"></span>{/if}
          <a href={sectionPath(item)}><Icon name={item.icon} size={19} />{item.name}</a>
          <details class="row-menu">
            <summary aria-label={'Действия «' + item.name + '»'}>⋯</summary>
            <div class="row-popover">
              <button type="button" class="quiet" onclick={() => select(item)}>Изменить</button>
              <button type="button" class="quiet" onclick={() => { select(); parent = item.id; }}>Добавить подраздел</button>
              <button type="button" class="quiet" disabled={busy || index === 0}
                onclick={() => submit({ action: 'sectionOrder', id: item.id, direction: 'up' })}>Выше</button>
              <button type="button" class="quiet" disabled={busy || index === items.length - 1}
                onclick={() => submit({ action: 'sectionOrder', id: item.id, direction: 'down' })}>Ниже</button>
            </div>
          </details>
        </div>
        {#if children.length && !collapsed.includes(item.id)}{@render tree(children, depth + 1)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section class="library-block"><h2>Структура</h2>
  {#if roots.length}{@render tree(roots, 0)}{:else}<p class="library-empty">Разделов пока нет.</p>{/if}
</section>
