<script lang="ts">
  const gradient = $props.id();
  let { compact = false }: { compact?: boolean } = $props();
</script>

<svg class="brand-horizon" viewBox="0 0 202 17" width={compact ? 82 : 202} height={compact ? 8 : 17} aria-hidden="true">
  <defs>
    <linearGradient id={gradient}>
      <stop stop-color="white" stop-opacity="0" />
      <stop offset=".27" stop-color="white" stop-opacity=".64" />
      <stop offset=".5" stop-color="white" />
      <stop offset=".73" stop-color="white" stop-opacity=".64" />
      <stop offset="1" stop-color="white" stop-opacity="0" />
    </linearGradient>
  </defs>
  <path d="M1 15 Q101 -10 201 15" fill="none" stroke={'url(#' + gradient + ')'} stroke-width="1" vector-effect="non-scaling-stroke" />
</svg>
