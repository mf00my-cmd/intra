<script lang="ts">
  import '@fontsource-variable/golos-text/wght.css';
  import { onMount } from 'svelte';
  import '../app.css';
  let { children } = $props();

  onMount(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/service-worker.js', { type: 'module' }).catch(() => undefined);
    }
  });
</script>

{@render children()}
