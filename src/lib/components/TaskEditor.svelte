<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { change } from '../library/client';
  import type { Task } from '../server/tasks';
  import Icon from './Icon.svelte';
  let { item, day: initialDay = '', timezone, parent }: { item?: Task; day?: string; timezone: string; parent?: string } = $props();
  let dialog: HTMLDialogElement;
  let title = $state('');
  let description = $state('');
  let day = $state('');
  let time = $state('');
  let priority = $state(0);
  let recurrence = $state('none');
  let reminder = $state<number | undefined>();
  let busy = $state(false);
  let error = $state('');
  function open() {
    title = item?.title ?? '';
    description = item?.description ?? '';
    day = item ? item.due_day ?? '' : initialDay;
    time = item?.due_at != null
      ? new Intl.DateTimeFormat('en-GB', { timeZone: item.timezone, hour:'2-digit',minute:'2-digit',hourCycle:'h23' }).format(item.due_at) : '';
    priority = item?.priority ?? 0;
    recurrence = item?.recurrence ?? 'none';
    reminder = item?.reminder_minutes ?? undefined;
    error = '';
    dialog.showModal();
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = '';
    try {
      const result = await change<{ id: string }>({ action: 'taskSave', id: item?.id, title, description,
        day: day || null, time: day && time ? time : null, timezone: item?.timezone ?? timezone, priority, parent, recurrence: day ? recurrence : 'none', reminder: day ? reminder ?? null : null });
      dialog.close();
      if (item) await invalidateAll();
      else await goto('/tasks/' + result.id);
    } catch (reason) { error = (reason as Error).message; }
    finally { busy = false; }
  }
</script>

<button class="icon-button" aria-label={item ? 'Редактировать задачу' : parent ? 'Новая подзадача' : 'Новая задача'} title={item ? 'Редактировать задачу' : parent ? 'Новая подзадача' : 'Новая задача'}
  onclick={open}><Icon name={item ? 'edit' : 'plus'} size={21} /></button>
<dialog class="context-sheet" aria-label={item ? 'Редактирование задачи' : 'Новая задача'} bind:this={dialog}>
  <header><h2>{item ? 'Редактировать' : 'Новая задача'}</h2><button class="icon-button" aria-label="Закрыть" onclick={() => dialog.close()}><Icon name="close" /></button></header>
  <form class="stack-form" onsubmit={submit}>
    <label>Название<input bind:value={title} maxlength="180" required /></label>
    <label>Описание<textarea bind:value={description} maxlength="8000" rows="3"></textarea></label>
    <div class="form-pair">
      <label>Дата<input type="date" bind:value={day} /></label>
      <label>Время<input type="time" bind:value={time} disabled={!day} /></label>
    </div>
    {#if day}<button type="button" class="quiet" onclick={() => { day = ''; time = ''; }}>Без даты</button>{/if}
    <label>Приоритет<select bind:value={priority}>
      <option value={0}>Обычный</option><option value={1}>Низкий</option><option value={2}>Средний</option><option value={3}>Высокий</option>
    </select></label>
    {#if day}
      <label>Повторение<select bind:value={recurrence}>
        <option value="none">Однократно</option><option value="daily">Ежедневно</option>
        <option value="weekly">Еженедельно</option><option value="monthly">Ежемесячно</option>
      </select></label>
      <label>Напомнить за, минут<input type="number" min="0" max="10080" bind:value={reminder} placeholder="Без напоминания" /></label>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <button class="quiet" disabled={busy}>Сохранить</button>
  </form>
</dialog>
