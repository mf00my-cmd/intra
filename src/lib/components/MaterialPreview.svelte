<script lang="ts">
  import type { Material } from '../server/materials';
  import Icon from './Icon.svelte';
  let { item, thumbnail = false }: { item:Material; thumbnail?:boolean } = $props();
  let dialog = $state<HTMLDialogElement>(null!);
  let scale = $state(1);
  const media = $derived('/media/' + item.asset_id);
</script>
{#if item.asset_id && item.mime?.startsWith('image/')}
  {#if thumbnail}
    <img class="material-thumb" src={media} alt={item.title} loading="lazy" decoding="async" />
  {:else}
    <button class="material-image" aria-label="Открыть на весь экран" onclick={() => { scale = 1; dialog.showModal(); }}>
      <img src={media} alt={item.title} loading="lazy" decoding="async" />
    </button>
    <dialog class="material-viewer" aria-label={item.title} bind:this={dialog}>
      <header><button class="quiet" onclick={() => scale = Math.max(1,scale - .5)} aria-label="Уменьшить">−</button>
        <button class="quiet" onclick={() => scale = Math.min(4,scale + .5)} aria-label="Увеличить">+</button>
        <button class="icon-button" onclick={() => dialog.close()} aria-label="Закрыть"><Icon name="close" /></button></header>
      <div class="material-zoom"><img src={media} alt={item.title} loading="lazy" style:width={scale * 100 + '%'} /></div>
    </dialog>
  {/if}
{:else if !thumbnail && item.asset_id && item.mime?.startsWith('video/')}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video src={media} controls preload="metadata" playsinline aria-label={item.title}></video>
{:else if !thumbnail && item.asset_id && item.mime?.startsWith('audio/')}
  <audio src={media} controls preload="metadata" aria-label={item.title}></audio>
{:else if !thumbnail && item.asset_id && item.mime === 'application/pdf'}
  <a class="quiet" href={media} target="_blank" rel="noopener">Открыть PDF</a>
{/if}
