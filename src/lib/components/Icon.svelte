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
    vector: 'M12 6.5 13.5 10.5 17.5 12 13.5 13.5 12 17.5 10.5 13.5 6.5 12 10.5 10.5z M5 7a8.6 8.6 0 0 1 14 0 M5 17a8.6 8.6 0 0 0 14 0 M6 3.5a10.5 10.5 0 0 0 0 17 M18 3.5a10.5 10.5 0 0 1 0 17',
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
    sparkle: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
    lock: 'M7 10V7a5 5 0 0 1 10 0v3 M5 10h14v11H5z M12 14v3',
    eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    eyeOff: 'M3 3l18 18 M10 6.2C16 5 20 9 22 12a17 17 0 0 1-3.1 3.2 M6.2 7.6A17 17 0 0 0 2 12s4 6 10 6a9 9 0 0 0 3-.5'
  };
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width={name === 'vector' ? 1 : 1.5} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name] ?? additionalIcons[name as keyof typeof additionalIcons]?.[1]} />
</svg>
