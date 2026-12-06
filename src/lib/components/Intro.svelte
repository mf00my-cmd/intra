<div class="intro" role="status" aria-label="Вход выполнен">
  <div class="aura"></div>
  <div class="ring first"></div>
  <div class="ring second"></div>
  <span class="brand">INTRA</span>
</div>

<style>
  .intro {
    position: fixed;
    inset: 0;
    z-index: 20;
    display: grid;
    place-items: center;
    background: #000;
    overflow: hidden;
  }
  .aura, .ring { position: absolute; width: min(81vw, 560px); aspect-ratio: 1; border-radius: 50%; }
  .aura {
    background: radial-gradient(ellipse at center, #5d43df 0%, #3727a6 26%, #21125e 45%, transparent 72%);
    filter: blur(25px);
    animation: glow 2.8s both;
  }
  .ring { border: 1px solid #9e8aff; animation: spread 2.27s .26s both; }
  .second { animation-delay: .49s; }
  .brand { position: relative; font-size: clamp(3rem, 11vw, 7.4rem); animation: mark 2.8s both; }
  @keyframes glow {
    0%, 6% { opacity: 0; transform: scale(.58); }
    38%, 57% { opacity: .94; transform: scale(1.13); }
    100% { opacity: 0; transform: scale(1.36); }
  }
  @keyframes spread {
    0% { opacity: 0; transform: scale(.38); }
    32% { opacity: .32; }
    100% { opacity: 0; transform: scale(1.28); }
  }
  @keyframes mark {
    0% { opacity: 0; transform: scale(.97); }
    15%, 79% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .brand, .ring, .aura { animation: none; }
    .ring, .aura { display: none; }
  }
</style>
