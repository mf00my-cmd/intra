<script lang="ts">
  const gradient = $props.id();
  let { compact = false }: { compact?: boolean } = $props();
</script>

<svg class="brand-horizon" class:compact viewBox="0 0 260 40" aria-hidden="true">
  <defs>
    <linearGradient id={gradient}>
      <stop stop-color="white" stop-opacity="0" />
      <stop offset=".22" stop-color="white" stop-opacity=".36" />
      <stop offset=".5" stop-color="white" />
      <stop offset=".78" stop-color="white" stop-opacity=".36" />
      <stop offset="1" stop-color="white" stop-opacity="0" />
    </linearGradient>
  </defs>
  <path d="M2 36 Q130 -31 258 36" fill="none" stroke={'url(#' + gradient + ')'} stroke-opacity=".33" stroke-width="5" class="horizon-glow" />
  <path d="M2 36 Q130 -31 258 36" fill="none" stroke={'url(#' + gradient + ')'} stroke-width="1.25" />
</svg>
