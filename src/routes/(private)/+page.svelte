<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import { sections } from '../../lib/sections';
</script>

<svelte:head><title>INTRA · Главная</title></svelte:head>

<div class="page-heading">
  <h1>Личное<br class="mobile-break" /> пространство</h1>
</div>

<nav aria-label="Разделы">
  <div class="section-grid">
    {#each sections.slice(0, 4) as section (section.id)}
      <a class="section-card" href={'/' + section.id}>
        <div class="card-top">
          <span class="card-icon"><Icon name={section.icon} size={24} /></span>
          <span class="card-arrow"><Icon name="arrow" size={18} /></span>
        </div>
        <div class="card-copy">
          <h2>{section.title}</h2>
          <p>{section.description}</p>
        </div>
      </a>
    {/each}
  </div>

  <a class="archive" href="/archive">
    <span class="card-icon"><Icon name="archive" size={22} /></span>
    <div><h2>Архив</h2><p>{sections[4].description}</p></div>
    <span class="archive-arrow"><Icon name="chevron" size={18} /></span>
  </a>
</nav>
