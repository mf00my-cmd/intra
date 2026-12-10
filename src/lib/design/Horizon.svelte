<script lang="ts">
  // Единственный фирменный мотив INTRA — монохромный горизонт.
  // Никакого цвета: только свет и его затухание.
  let { width = 320, intensity = 0.5, class: cls = '' }: {
    width?: number;
    intensity?: number;
    class?: string;
  } = $props();
  const id = $props.id();
</script>

<svg
  class="horizon {cls}"
  viewBox="0 0 320 90"
  {width}
  height={Math.round(width * 90 / 320)}
  fill="none"
  aria-hidden="true"
  style="--i:{intensity}"
>
  <defs>
    <linearGradient id="h-{id}" x1="0" x2="320" y1="0" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff" stop-opacity="0" />
      <stop offset="0.2" stop-color="#fff" stop-opacity="0.28" />
      <stop offset="0.5" stop-color="#fff" stop-opacity="1" />
      <stop offset="0.8" stop-color="#fff" stop-opacity="0.28" />
      <stop offset="1" stop-color="#fff" stop-opacity="0" />
    </linearGradient>
  </defs>
  <!-- мягкое свечение -->
  <path d="M4 86 Q160 -38 316 86" stroke="url(#h-{id})" stroke-width="7"
    stroke-opacity="calc(var(--i) * 0.16)" class="glow" />
  <!-- чёткая линия света -->
  <path d="M4 86 Q160 -38 316 86" stroke="url(#h-{id})" stroke-width="1.1"
    stroke-opacity="calc(var(--i) + 0.25)" />
</svg>

<style>
  .horizon { display: block; overflow: visible; pointer-events: none; }
  .glow { filter: blur(6px); }
</style>
