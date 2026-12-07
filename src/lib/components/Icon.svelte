<script lang="ts">
  import { additionalIcons } from '../library/section-icons';
  let { name, size = 22 }: { name: string; size?: number } = $props();

  const paths: Record<string, string> = {
    'sort-direction': 'M12 19V5m-6 6 6-6 6 6',
    check: 'm5 12 4 4L19 6',
    double: 'M6 5l6 5 6-5 M6 12l6 5 6-5',
    layers: 'M12 3 3 8l9 5 9-5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
    loop: 'M6 8a7 7 0 0 1 12-1l2 2M20 5v4h-4 M18 16a7 7 0 0 1-12 1l-2-2M4 19v-4h4',
    'panel-left': 'M3.5 5h17v14h-17z M9 5v14',
    close: 'M6 6l12 12M18 6 6 18',
    clip: 'M8 13l6-6a2 2 0 1 1 3 3l-8 8a4 4 0 0 1-6-6l9-9a5 5 0 0 1 7 7l-9 9',
    trash: 'M4 6h16 M9 6V4h6v2 M6 6l1 14h10l1-14 M10 10v6 M14 10v6',
    focus: 'M8 4H4v4 M16 4h4v4 M20 16v4h-4 M4 16v4h4',
    pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3z M12 15v6',
    more: 'M5 12h.1 M12 12h.1 M19 12h.1',
    edit: 'm4 20 4-.8L20 7l-3-3L5 16z M14.5 6.5l3 3',
    sort: 'M5 6h14 M5 12h10 M5 18h6',
    link: 'M10 14l4-4 M8 16l-2 2a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0 M16 8l2-2a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0',
    notes: 'M6 3.5h8l4 4v13H6z M14 3.5v4h4 M9 12h6 M9 16h6',
    tasks: 'M4 6h16v14H4z M4 10h16 M8 4v4 M16 4v4 M8 15l2 2 5-5',
    materials: 'M4 5h16v14H4z M4 17l5-5 4 4 2-2 5 5 M15 9h.01',
    other: 'M4 7h6l2 2h8v10H4z',
    archive: 'M4 4h16v5H4z M6 9v11h12V9 M10 13h4',
    radio: 'M4 9h16v11H4z M5 9l13-5 M8 13h.01 M8 16h.01 M12 14h5 M12 17h5',
    search: 'M20 20l-4.5-4.5 M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0z',
    menu: 'M5 8h14 M5 16h14',
    arrow: 'M8 16l8-8 M8 8h8v8',
    back: 'M19 12H5 M11 6l-6 6 6 6',
    chevron: 'M9 5l7 7-7 7',
    plus: 'M12 5v14 M5 12h14',
    microphone: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v4 M8 22h8',
    sparkle: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
    lock: 'M7 10V7a5 5 0 0 1 10 0v3 M5 10h14v11H5z M12 14v3',
    eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    eyeOff: 'M3 3l18 18 M10 6.2C16 5 20 9 22 12a17 17 0 0 1-3.1 3.2 M6.2 7.6A17 17 0 0 0 2 12s4 6 10 6a9 9 0 0 0 3-.5'
  };
</script>

{#if name === 'vector'}
  <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
    <g stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none">
      <circle cx="60" cy="60" r="48"/>
      <circle cx="60" cy="60" r="42" stroke-width=".85"/>
      <path d="M60 102 L35.3 26 L99.9 47 L20.1 47 L84.7 26Z" stroke-width=".85"/>
      <g fill="currentColor">
        <circle cx="60" cy="15" r="1.6"/>
        {#each [72, 144, 216, 288] as degrees (degrees)}
          <circle cx="60" cy="15" r="1.6" transform={'rotate(' + degrees + ' 60 60)'}/>
        {/each}
      </g>
      <path d="M47 11 Q60 0 73 11" stroke-width=".7"/>
      <path d="M60 1 Q61 8 68 9 Q61 10 60 17 Q59 10 52 9 Q59 8 60 1Z" fill="currentColor" stroke="none"/>
      <circle cx="60" cy="25" r="6" fill="var(--vector-sigil-background, #080808)"/>
      <path d="M56 30 L56 34 L45 35 L21 43 L20 47 L47 42 L51 46 L52 70 L54 79 L57 101 L63 101 L66 79 L68 70 L69 46 L73 42 L100 47 L99 43 L75 35 L64 34 L64 30" stroke-width="1.65"/>
      <path d="M60 76 V102" stroke-width=".9"/>
      <path d="M23 54 Q60 20 97 54 Q60 88 23 54Z" fill="var(--vector-sigil-background, #080808)" stroke-width="1.9"/>
      <path d="M23 54 L60 26 L97 54 L60 82Z" stroke-width="1.1"/>
      <path d="M32 54 L60 34 L88 54 L60 74Z" stroke-width=".65"/>
      <circle cx="60" cy="54" r="14" fill="var(--vector-sigil-background, #080808)"/>
      <circle cx="60" cy="54" r="11" stroke-width=".7"/>
      <g stroke-width=".8">
        <path d="M60 41 V45"/>
        {#each Array.from({length: 15}, (_, index) => (index + 1) * 22.5) as degrees (degrees)}
          <path d="M60 41 V45" transform={'rotate(' + degrees + ' 60 54)'}/>
        {/each}
      </g>
      <circle cx="60" cy="54" r="9" fill="currentColor"/>
      <circle cx="60" cy="52" r="7.5" fill="var(--vector-sigil-background, #080808)" stroke="none"/>
      <path d="M60 47 L62 54 L60 61 L58 54Z" fill="currentColor" stroke="none"/>
    </g>
  </svg>
{:else}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={paths[name] ?? additionalIcons[name as keyof typeof additionalIcons]?.[1]} />
  </svg>
{/if}
