export function playIntro(audio: AudioContext) {
  const start = audio.currentTime + 0.02;
  const master = audio.createGain();
  master.gain.value = 0.44;
  master.connect(audio.destination);

  function tone(type: OscillatorType, frequency: number, offset: number,
    attack: number, duration: number, volume: number, endFrequency = frequency) {
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    const at = start + offset;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(volume, at + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(envelope).connect(master);
    oscillator.start(at);
    oscillator.stop(at + duration);
  }

  tone('sine', 78, 0.03, 0.075, 1.15, 0.6, 43);
  tone('sine', 130.81, 0.16, 0.43, 2.13, 0.15);
  tone('triangle', 196, 0.26, 0.54, 2.16, 0.075);
  tone('sine', 311.13, 0.43, 0.44, 1.95, 0.085);
  tone('sine', 1046.5, 0.76, 0.06, 1.41, 0.045, 1045);
  tone('sine', 1568, 0.9, 0.048, 1.26, 0.019);
}
