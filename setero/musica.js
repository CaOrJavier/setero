/* Música ambiental generativa para Setero.
   Todo sintetizado con Web Audio: una capa de acordes muy suaves (pad) con reverberación
   y notas sueltas tipo arpa/kalimba sobre una escala pentatónica. Nunca se repite igual.
   El ambiente cambia con la estación, el tiempo y la hora (más oscuro y escaso al anochecer).

   API: window.SeteroMusic
     .on                     — si está activada (se recuerda en localStorage)
     .set(on)                — activar / desactivar
     .unlock()               — llamar desde un gesto del usuario (clic) para poder sonar
     .mood({ season, weather, night, menu }) — ajustar el ambiente
*/
(function () {
  const KEY = 'setero.music', VKEY = 'setero.vol.music';
  // volumen 0..1 (barra); si no hay, se hereda del antiguo interruptor sí/no
  const savedVol = (() => { try { const v = localStorage.getItem(VKEY); if (v !== null) return Math.max(0, Math.min(1, +v || 0)); return localStorage.getItem(KEY) === '0' ? 0 : 0.7; } catch (e) { return 0.7; } })();

  /* Un solo AudioContext compartido con los efectos del juego (dos contextos a la vez dan cortes y chasquidos),
     con un limitador al final para que nunca sature. */
  const Audio = window.SeteroAudio = {
    ac: null, bus: null,
    ctx() {
      if (this.ac) return this.ac;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      let ac; try { ac = new AC({ latencyHint: 'balanced' }); } catch (e) { ac = new AC(); }
      const lim = ac.createDynamicsCompressor();
      lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
      lim.connect(ac.destination);
      this.ac = ac; this.bus = lim; return ac;
    },
  };

  // Progresiones (grados en semitonos sobre la tónica) y escalas por ambiente
  const MOODS = {
    pri: { root: 62, prog: [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]], scale: [0, 2, 4, 7, 9], tempo: 1.0, bright: 1.0 },   // re mayor, luminoso
    ver: { root: 60, prog: [[0, 4, 7, 14], [9, 12, 16, 19], [5, 9, 12, 16], [7, 12, 14, 19]], scale: [0, 2, 4, 7, 9], tempo: 0.9, bright: 0.9 },   // do mayor, cálido
    oto: { root: 57, prog: [[0, 3, 7, 10], [8, 12, 15, 19], [3, 7, 10, 14], [10, 14, 17, 21]], scale: [0, 3, 5, 7, 10], tempo: 0.85, bright: 0.75 }, // la menor, otoñal
    inv: { root: 55, prog: [[0, 3, 7, 14], [5, 8, 12, 15], [8, 12, 15, 19], [3, 7, 10, 14]], scale: [0, 2, 3, 7, 10], tempo: 0.7, bright: 0.6 },   // sol menor, frío
  };
  const midi = n => 440 * Math.pow(2, (n - 69) / 12);

  const M = {
    on: savedVol > 0, vol: savedVol, ac: null, out: null, rev: null, dry: null, filt: null, playing: false,
    cur: { season: 'oto', weather: 'sol', night: 0, menu: true },
    chordIx: 0, nextChord: 0, nextNote: 0, timer: 0,

    unlock() {
      if (!this.on) return;
      this.init();
      if (this.ac && this.ac.state === 'suspended') this.ac.resume();
      this.start();
    },
    set(on) { this.setVol(on ? (this.vol || 0.7) : 0); },
    setVol(v) {
      v = Math.max(0, Math.min(1, +v || 0)); this.vol = v; const was = this.on; this.on = v > 0;
      try { localStorage.setItem(VKEY, String(v)); localStorage.setItem(KEY, this.on ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
      if (this.on && !was) this.unlock(); else if (!this.on && was) this.stop(); else this.mood();
    },
    mood(m) {
      Object.assign(this.cur, m || {});
      if (!this.out) return;
      const t = this.ac.currentTime, b = this.bright();
      this.filt.frequency.setTargetAtTime(700 + 2600 * b, t, 2);
      this.out.gain.setTargetAtTime(this.playing ? this.level() : 0, t, 1.5);
    },
    bright() {
      const md = MOODS[this.cur.season] || MOODS.oto, w = this.cur.weather;
      let b = md.bright * (1 - 0.55 * (this.cur.night || 0));
      if (w === 'niebla' || w === 'nubes') b *= 0.8; if (w === 'tormenta' || w === 'llovizna') b *= 0.7; if (w === 'nieve' || w === 'helada') b *= 0.85;
      return b;
    },
    level() { return (this.cur.menu ? 0.2 : 0.15) * (this.cur.weather === 'tormenta' ? 0.7 : 1) * this.vol * this.vol * 1.6; },

    init() {
      if (this.ac) return;
      const ac = Audio.ctx(); if (!ac) return; this.ac = ac;
      this.out = ac.createGain(); this.out.gain.value = 0; this.out.connect(Audio.bus);
      this.filt = ac.createBiquadFilter(); this.filt.type = 'lowpass'; this.filt.frequency.value = 2400; this.filt.Q.value = 0.3;
      // reverberación: respuesta al impulso generada (ruido con caída exponencial, estéreo)
      const len = ac.sampleRate * 3, ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      this.rev = ac.createConvolver(); this.rev.buffer = ir;
      const wet = ac.createGain(); wet.gain.value = 0.55; this.dry = ac.createGain(); this.dry.gain.value = 0.5;
      this.filt.connect(this.dry); this.dry.connect(this.out);
      this.filt.connect(this.rev); this.rev.connect(wet); wet.connect(this.out);
    },
    start() {
      if (!this.ac || this.playing) return;
      this.playing = true; this.nextChord = this.ac.currentTime + 0.2; this.nextNote = this.ac.currentTime + 2.5;
      this.out.gain.setTargetAtTime(this.level(), this.ac.currentTime, 2.5);
      this.mood();
      clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 250);
    },
    stop() {
      if (!this.ac) return; this.playing = false; clearInterval(this.timer);
      this.out.gain.setTargetAtTime(0, this.ac.currentTime, 0.8);
    },

    // planificador: va colocando acordes y notas un poco por delante del tiempo real
    tick() {
      if (!this.playing || document.hidden) return;
      const ac = this.ac, now = ac.currentTime, md = MOODS[this.cur.season] || MOODS.oto, slow = 1 / md.tempo;
      while (this.nextChord < now + 1) {
        const ch = md.prog[this.chordIx % md.prog.length], dur = 9 * slow;
        this.pad(ch.map(s => md.root - 12 + s), this.nextChord, dur + 3);
        this.chordIx++; this.nextChord += dur;
      }
      while (this.nextNote < now + 1) {
        const night = this.cur.night || 0, sparse = (this.cur.menu ? 1.1 : 1.4) * (1 + night * 1.2) * slow;
        if (Math.random() < 0.82) {
          const deg = md.scale[(Math.random() * md.scale.length) | 0], oct = Math.random() < 0.3 ? 24 : 12;
          const chord = md.prog[(this.chordIx + md.prog.length - 1) % md.prog.length];
          const n = md.root + oct + (Math.random() < 0.4 ? chord[(Math.random() * chord.length) | 0] % 12 : deg);
          this.pluck(n, this.nextNote, 0.05 + Math.random() * 0.035);
          if (Math.random() < 0.25) this.pluck(n + (Math.random() < 0.5 ? 7 : 12), this.nextNote + 0.18 + Math.random() * 0.2, 0.03);
        }
        this.nextNote += (1.2 + Math.random() * 2.6) * sparse;
      }
    },
    pad(notes, t, dur) {
      const ac = this.ac, g = ac.createGain(), atk = 3.2, rel = 3.5, vol = 0.05;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.setValueAtTime(vol, t + Math.max(atk, dur - rel)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      g.connect(this.filt);
      for (const n of notes) for (const det of [-6, 5]) {
        const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = midi(n); o.detune.value = det + (Math.random() - 0.5) * 4;
        const og = ac.createGain(); og.gain.value = 1 / (notes.length * 2); o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 0.1);
      }
    },
    pluck(n, t, vol) {
      const ac = this.ac, f = midi(n), o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(), pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
      o.type = 'sine'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2.01;
      const g2 = ac.createGain(); g2.gain.value = 0.25;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
      o.connect(g); o2.connect(g2); g2.connect(g);
      if (pan) { pan.pan.value = (Math.random() - 0.5) * 1.2; g.connect(pan); pan.connect(this.filt); } else g.connect(this.filt);
      o.start(t); o2.start(t); o.stop(t + 3); o2.stop(t + 3);
    },
  };
  document.addEventListener('visibilitychange', () => { if (!M.ac) return; if (document.hidden) M.out.gain.setTargetAtTime(0, M.ac.currentTime, 0.3); else if (M.playing) M.out.gain.setTargetAtTime(M.level(), M.ac.currentTime, 1); });
  window.SeteroMusic = M;
})();
