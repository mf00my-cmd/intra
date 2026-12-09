<script lang="ts">
  import Icon from '../../lib/components/Icon.svelte';
  import type { PageProps } from './$types';
  import { onMount } from 'svelte';
  import { invalidate } from '$app/navigation';
  let { data }: PageProps = $props();
  const secondary = $derived(data.roots.filter(item => item.id !== 'vector'));
  const vector = $derived(data.roots.find(item => item.id === 'vector'));
  const plural = new Intl.PluralRules('ru');
  function count(n: number | null, forms: [string,string,string]) {
    if (n === null) return '—';
    return n + ' ' + forms[plural.select(n) === 'one' ? 0 : plural.select(n) === 'few' ? 1 : 2];
  }
  onMount(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void invalidate('intra:home-attention'); };
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  });
</script>
<svelte:head><title>INTRA · Главная</title></svelte:head>
<div class="intra-home">
  <div class="home-identity">
    <h1 class="brand-title">INTRA</h1>
    <div class="planet-window" aria-hidden="true"><div class="planet"></div></div>
  </div>
  <nav class="modules-stack" aria-label="Разделы">
    <div class="top-row">
      {#each secondary as item (item.id)}
        <a class="module-card" href={item.href} aria-label={item.name}>
          <span class="module-icon">
            {#if item.id === 'tasks'}
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>
            {:else if item.id === 'materials'}
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l5 5v13H6zM14 3v5h5"/></svg>
            {:else}<Icon name={item.icon} size={26}/>{/if}
          </span>
          <h2>{item.name}</h2>
          <span class="metrics">
            {#if item.id === 'notes'}
              <span>{count(data.counts.topics,['тема','темы','тем'])}</span>
              <span>{count(data.counts.notes,['запись','записи','записей'])}</span>
            {:else if item.id === 'tasks'}
              <span>{count(data.counts.tasks,['задача','задачи','задач'])}</span><span>Сегодня</span>
            {:else}<span>{count(data.counts.materials,['объект','объекта','объектов'])}</span><span>Архив</span>{/if}
          </span>
        </a>
      {/each}
    </div>
    {#if vector}
      <a class="home-tile vector-banner" class:vector-attention={data.vectorAttention} href={vector.href} aria-label={vector.name}>
        <span class="dna" aria-hidden="true">
          <svg width="42" height="42" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <g transform="rotate(43 24 24)"><path d="M13 3C13 15 35 17 35 29S13 36 13 45M35 3C35 15 13 17 13 29S35 36 35 45"/><path d="M15 8h18M19 14h10M19 24h10M15 30h18M19 37h10M15 43h18" stroke-width="1.6"/></g>
          </svg>
        </span>
        <span class="vector-copy"><strong>Вектор</strong><span class="vector-status"><span class="status-dot"></span>{data.vectorAttention ? 'Требует внимания' : 'Нет новых уведомлений'}</span></span>
        <span class="vector-arrow" aria-hidden="true">→</span>
      </a>
    {/if}
  </nav>
</div>
<style>
  .intra-home {width:min(100%,520px); margin:auto; min-height:calc(100svh - 64px - 16px - env(safe-area-inset-bottom)); display:flex; flex-direction:column; justify-content:space-between; gap:24px; padding-bottom:16px; box-sizing:border-box;}
  .home-identity {display:flex; flex-direction:column; align-items:center; justify-content:center; flex:1; min-height:250px; margin:0; padding-top:clamp(24px,8svh,78px); gap:clamp(36px,6svh,60px);}
  .brand-title {font-size:clamp(3.1rem,18vw,5.7rem);font-weight:900;letter-spacing:-.035em;line-height:1;color:white;margin:0;}
  .planet-window {position:relative;width:min(100vw,560px);height:clamp(100px,17svh,150px);overflow:hidden;flex:none;
    mask-image:linear-gradient(to bottom,transparent 0%,#000 14%,#000 67%,transparent 100%),linear-gradient(to right,transparent 0%,#000 9%,#000 91%,transparent 100%);
    mask-composite:intersect;
  }
  .planet {position:absolute;width:135%;aspect-ratio:1;left:50%;top:20px;transform:translateX(-50%);border-radius:50%;background:#000;box-shadow:0 -6px 12px -4px #dce5ff,0 -17px 30px -8px #8493f2,0 -22px 48px -12px #454bb8,inset 0 8px 13px -4px #f4f6ff,inset 0 20px 24px -6px #6678c3,inset 0 35px 36px -12px #272e63;}
  .modules-stack {display:flex;flex-direction:column;gap:16px;}
  .top-row {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}
  .module-card {display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:10px;min-width:0;min-height:clamp(126px,17svh,156px);padding:12px 10px;background:#15161b;border:1px solid #303139;border-radius:12px;text-decoration:none;color:#f5f5f7;box-sizing:border-box;}
  .module-icon {color:#9295a4;display:flex;margin-bottom:3px;}
  .module-card h2 {font-size:clamp(.79rem,3.7vw,1.05rem);font-weight:650;line-height:1.15;letter-spacing:-.025em;margin:0;white-space:nowrap;}
  .metrics {display:flex;flex-direction:column;gap:3px;font-size:clamp(.69rem,3.1vw,.88rem);line-height:1.28;color:#9697a1;}
  .vector-banner {display:flex;align-items:center;gap:14px;min-height:94px;padding:14px 18px;border:1.5px solid #7770ef;border-radius:16px;background:#111119;box-shadow:0 0 14px #5651d45c,inset 0 0 12px #544cb335;text-decoration:none;color:#fff;box-sizing:border-box;}
  .vector-banner.vector-attention {border-color:#9c80ff;box-shadow:0 0 20px #6555f68c,inset 0 0 15px #7261f55c;}
  .dna {display:flex;color:#9583ff;filter:drop-shadow(0 0 9px #7861ed80);flex:none;}
  .vector-copy {display:flex;flex:1;flex-direction:column;gap:8px;min-width:0;}
  .vector-copy strong {font-size:1.16rem;font-weight:700;}
  .vector-status {display:flex;align-items:center;gap:7px;color:#a49af0;font-size:.73rem;line-height:1.25;}
  .status-dot {width:7px;height:7px;border-radius:50%;background:#77728f;flex:none;}
  .vector-attention .status-dot {background:#9c80ff;box-shadow:0 0 8px #8b5cf6;}
  .vector-arrow {color:#b0a1ff;font-size:1.6rem;flex:none;}
  @media(max-width:370px){.module-card{padding-inline:7px;}.top-row{gap:7px;}.module-card h2{font-size:.77rem;}}
  @media(max-height:650px){.home-identity{padding-top:12px;gap:22px;min-height:190px;}.planet-window{height:95px;}.intra-home{gap:12px;}}
</style>
