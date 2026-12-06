<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { ActionData } from './$types';
  import Icon from '$lib/components/Icon.svelte';
  import Intro from '$lib/components/Intro.svelte';
  import { defaults, preferences, savePreferences } from '$lib/preferences';
  import { playIntro } from '$lib/intro-audio';

  let { form }: { form: ActionData } = $props();
  let options = $state({ ...defaults });
  let visible = $state(false);
  let busy = $state(false);
  let intro = $state(false);
  onMount(() => { options = preferences(); });

  const login: SubmitFunction = ({ action, cancel }) => {
    if (busy || action.href !== new URL('/login', window.location.origin).href) {
      cancel();
      return;
    }
    busy = true;
    const animate = options.intro && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    let audio: AudioContext | undefined;
    if (animate && options.sound && 'AudioContext' in window) {
      try {
        audio = new AudioContext();
        void audio.resume().catch(() => undefined);
      } catch {
        audio = undefined;
      }
    }

    return async ({ result, update }) => {
      try {
        if (result.type === 'redirect' && animate) {
          intro = true;
          if (audio?.state === 'running') playIntro(audio);
          await new Promise((resolve) => setTimeout(resolve, 2800));
        }
        await update();
      } finally {
        if (audio && audio.state !== 'closed') void audio.close().catch(() => undefined);
        intro = false;
        busy = false;
      }
    };
  };
</script>

<svelte:head><title>INTRA · Вход</title></svelte:head>

<main class="login">
  <div class="login-inner">
    <div class="login-identity">
      <span class="brand login-brand">INTRA</span>
      <p>Личное пространство</p>
    </div>

    <form method="POST" action="/login" use:enhance={login} aria-busy={busy}>
      <h1>Вход</h1>
      <label for="password">Пароль владельца</label>
      <div class="password">
        <input id="password" name="password" type={visible ? 'text' : 'password'}
          autocomplete="current-password" maxlength="1024" required placeholder="Введите пароль" />
        <button class="icon-button" type="button" aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          onclick={() => visible = !visible}><Icon name={visible ? 'eyeOff' : 'eye'} size={19} /></button>
      </div>
      {#if form?.message}<p class="form-error" role="alert">{form.message}</p>{/if}
      <button class="enter" disabled={busy}>{busy ? 'Вход…' : 'Войти'} <Icon name="arrow" size={18} /></button>
    </form>

    <details class="login-options">
      <summary>Параметры входа</summary>
      <label><input type="checkbox" bind:checked={options.intro} onchange={() => savePreferences(options)} /> Заставка</label>
      <label><input type="checkbox" bind:checked={options.sound} onchange={() => savePreferences(options)} /> Звук заставки</label>
    </details>
  </div>
</main>

{#if intro}<Intro />{/if}
