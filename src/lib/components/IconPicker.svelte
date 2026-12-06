<script lang="ts">
  import { sectionIcons } from '../library/model';
  import Icon from './Icon.svelte';
  let { value = $bindable('other') }: { value?: string } = $props();
  let label = $derived(sectionIcons.find(([id]) => id === value)?.[1] ?? value);
</script>

<fieldset class="icon-picker">
  <legend>Иконка</legend>
  <div class="icon-preview"><Icon name={value} size={26} /><output>{label}</output></div>
  <div class="icon-grid">
    {#each sectionIcons as [id, name] (id)}
      <button type="button" class="icon-button" aria-label={name} title={name}
        aria-pressed={value === id} onclick={() => value = id}><Icon name={id} size={21} /></button>
    {/each}
  </div>
</fieldset>
