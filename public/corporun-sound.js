'use strict';

// Corpo Run's music and sounds. Everything is made here from plain tones: nothing recorded, nothing borrowed. Each level
// has a song of its own. The arcade's Sound and Music switches decide what's heard (`follow`, called every frame).

const CorpoSound = (() => {
  const { seeded, rnd } = CorpoData;
  const Snd = (() => {
    let ac, master, mus, fx, duck, noise, next = 0, step = 0, timer, song = null, boss = false, held = false; const last = {};
    const on = { music: true, fx: true };
    function start() {
      if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C();
      master = ac.createDynamicsCompressor(); master.threshold.value = -14; master.ratio.value = 5; master.connect(ac.destination);
      mus = ac.createGain(); fx = ac.createGain(); duck = ac.createGain(); duck.connect(mus); mus.connect(master); fx.connect(master);
      mus.gain.value = on.music ? .5 : 0; fx.gain.value = on.fx ? .55 : 0;
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      timer = setInterval(tick, 40);
    }
    const hz = n => 440 * 2 ** ((n - 69) / 12);
    function tone(o) { // f, to, t, d, type, v, out, lp
      const t = o.t ?? ac.currentTime, a = ac.createOscillator(), g = ac.createGain(); a.type = o.type || 'square'; a.frequency.setValueAtTime(o.f, t); if (o.to) a.frequency.exponentialRampToValueAtTime(o.to, t + o.d); if (o.det) a.detune.value = o.det;
      g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(o.v, t + (o.a || .004)); g.gain.exponentialRampToValueAtTime(.0001, t + o.d);
      let n = a; if (o.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q || 2; f.frequency.setValueAtTime(o.lp, t); if (o.lpTo) f.frequency.exponentialRampToValueAtTime(o.lpTo, t + o.d); a.connect(f); n = f; }
      n.connect(g); g.connect(o.out || fx); a.start(t); a.stop(t + o.d + .02);
    }
    function hiss(o) { const t = o.t ?? ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; f.type = o.type || 'lowpass'; f.Q.value = o.q || 1; f.frequency.setValueAtTime(o.f, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.d); g.gain.setValueAtTime(o.v, t); g.gain.exponentialRampToValueAtTime(.0001, t + o.d); s.connect(f); f.connect(g); g.connect(o.out || fx); s.start(t, Math.random()); s.stop(t + o.d + .02); }
    const SCALE = [0, 2, 3, 5, 7, 8, 10];
    function compose(n) {
      const r = seeded(n * 104729 + 5), root = 33 + Math.floor(r() * 7), prog = [[0, 5, 3, 6], [0, 0, 5, 4], [0, 3, 5, 6], [0, 6, 5, 4], [0, 2, 5, 3]][Math.floor(r() * 5)];
      const arp = Array.from({ length: 16 }, () => r() < .72 ? Math.floor(r() * 5) * 2 % 7 + (r() < .3 ? 7 : 0) : -1), bass = Array.from({ length: 16 }, (_, i) => i % 4 === 0 ? (r() < .5 ? 1 : 0) : r() < .8 ? 1 : 0), lead = Array.from({ length: 32 }, () => r() < .24 ? Math.floor(r() * 7) : -1);
      return { root, prog, arp, bass, lead, bpm: 118 + Math.floor(n * .9) + Math.floor(r() * 8), oct: r() < .5 ? 24 : 36 };
    }
    const note = (deg, base) => base + SCALE[((deg % 7) + 7) % 7] + 12 * Math.floor(deg / 7);
    function tick() {
      if (!song || !on.music || ac.state !== 'running') { next = 0; return; }
      if (next < ac.currentTime) next = ac.currentTime + .05;
      const s16 = 60 / (song.bpm + (boss ? 10 : 0)) / 4;
      while (next < ac.currentTime + .16) {
        const i = step % 16, bar = Math.floor(step / 16), ch = song.prog[bar % 4], t = next, full = bar % 16 >= 4 || boss, hot = bar % 16 >= 8 || boss;
        if (i % 4 === 0) { tone({ t, f: 150, to: 42, d: .2, type: 'sine', v: .9, out: mus }); duck.gain.setValueAtTime(.35, t); duck.gain.linearRampToValueAtTime(1, t + s16 * 3); }
        if (full && i % 8 === 4) { hiss({ t, f: 1900, type: 'bandpass', q: .7, d: .17, v: .5, out: mus }); tone({ t, f: 210, to: 130, d: .1, type: 'triangle', v: .3, out: mus }); }
        if (hot || i % 4 === 2) hiss({ t, f: 8500, type: 'highpass', d: i % 4 === 2 ? .07 : .025, v: i % 4 === 2 ? .17 : .08, out: mus });
        if (song.bass[i]) { const f = hz(note(ch, song.root)); for (const det of [-7, 7]) tone({ t, f, d: s16 * 1.1, type: 'sawtooth', v: .2, det, lp: boss ? 1500 : 900, lpTo: 160, q: 7, out: duck }); }
        if (full && song.arp[i] >= 0) tone({ t, f: hz(note(ch + song.arp[i], song.root + song.oct)), d: s16 * 1.7, type: 'square', v: .055, lp: 2600, lpTo: 600, out: duck });
        if (hot && song.lead[step % 32] >= 0) tone({ t, f: hz(note(ch + song.lead[step % 32], song.root + 36)), d: s16 * 5, type: 'sawtooth', v: .06, a: .03, lp: 2200, lpTo: 900, out: duck });
        if (i === 0) for (const k of [0, 2, 4]) tone({ t, f: hz(note(ch + k, song.root + 24)), d: s16 * 15, type: 'sawtooth', v: .035, a: .15, lp: 700, det: k * 3 - 6, out: duck });
        if (boss && i % 8 === 6) tone({ t, f: hz(song.root + 25), d: s16 * 1.5, type: 'sawtooth', v: .07, lp: 1800, out: duck });
        next += s16; step++;
      }
    }
    const F = {
      shot() { tone({ f: rnd(1150, 1300), to: 340, d: .07, type: 'square', v: .05, lp: 3200 }); },
      hit() { hiss({ f: 3200, type: 'bandpass', d: .035, v: .1 }); },
      boom(k = 1) { hiss({ f: 1700, to: 90, d: .24 + .2 * k, v: .32 + .15 * k }); tone({ f: 170, to: 34, d: .22 + .16 * k, type: 'sine', v: .38 + .2 * k }); },
      big() { for (let i = 0; i < 6; i++) { const t = ac.currentTime + i * .13; hiss({ t, f: 2400, to: 60, d: .8, v: .5 }); tone({ t, f: rnd(110, 220), to: 26, d: .7, type: 'sine', v: .55 }); } },
      cred(k = 0) { const f = hz(76 + SCALE[k % 7] + 12 * (Math.floor(k / 7) % 2)); tone({ f, d: .09, type: 'triangle', v: .13 }); tone({ t: ac.currentTime + .04, f: f * 1.5, d: .12, type: 'sine', v: .1 }); },
      mod() { [0, 4, 7, 12].forEach((n, i) => tone({ t: ac.currentTime + i * .055, f: hz(64 + n), d: .2, type: 'sawtooth', v: .13, lp: 3200 })); },
      hurt() { tone({ f: 420, to: 90, d: .2, type: 'sawtooth', v: .24, lp: 1800 }); hiss({ f: 5200, to: 700, type: 'bandpass', d: .16, v: .28 }); },
      broke() { for (let i = 0; i < 3; i++) tone({ t: ac.currentTime + i * .12, f: 880, to: 440, d: .11, type: 'square', v: .15 }); hiss({ f: 7000, to: 300, d: .5, v: .4 }); },
      full() { tone({ f: 300, to: 1200, d: .35, type: 'triangle', v: .14 }); },
      emp() { tone({ f: 900, to: 38, d: .85, type: 'sawtooth', v: .35, lp: 4200, lpTo: 100 }); hiss({ f: 200, to: 7000, d: .5, v: .28, type: 'bandpass' }); },
      rail() { tone({ f: 70, to: 46, d: 1.15, type: 'sawtooth', v: .42, lp: 1300 }); tone({ f: 2200, to: 1300, d: 1.1, type: 'square', v: .07 }); hiss({ f: 3800, d: 1.1, v: .22, type: 'bandpass' }); },
      salvo() { for (let i = 0; i < 10; i++) hiss({ t: ac.currentTime + i * .05, f: 900, to: 4200, d: .16, v: .16, type: 'bandpass' }); },
      warn() { for (let i = 0; i < 4; i++) tone({ t: ac.currentTime + i * .5, f: 330, to: 620, d: .42, type: 'sawtooth', v: .18, lp: 1700 }); },
      laser() { tone({ f: 140, to: 110, d: .5, type: 'sawtooth', v: .2, lp: 2600 }); },
      clear() { [0, 3, 7, 10, 12, 15].forEach((n, i) => tone({ t: ac.currentTime + i * .1, f: hz(60 + n), d: .5, type: 'sawtooth', v: .12, lp: 2600 })); },
      lose() { [12, 10, 7, 3, 0].forEach((n, i) => tone({ t: ac.currentTime + i * .17, f: hz(48 + n), d: .5, type: 'sawtooth', v: .15, lp: 1500 })); },
      ready() { tone({ f: 660, d: .07, type: 'square', v: .09 }); tone({ t: ac.currentTime + .08, f: 990, d: .12, type: 'square', v: .09 }); },
      tap() { tone({ f: 900, to: 1300, d: .05, type: 'square', v: .07 }); }
    };
    return {
      start, on, play(n, k) { if (!ac || !on.fx || ac.state !== 'running') return; const gap = { hit: .045, boom: .04, cred: .035 }[n] || .02; if (ac.currentTime - (last[n] || -1) < gap) return; last[n] = ac.currentTime; F[n](k); },
      song(n) { song = compose(n); step = 0; boss = false; }, boss(v) { boss = v; }, stop() { song = null; },
      // The arcade's switches, and whether the game stands still (paused, or something is open over it).
      follow({ sound, music, still }) {
        const set = (k, v) => { if (on[k] === v) return; on[k] = v; if (ac) (k === 'music' ? mus : fx).gain.setTargetAtTime(v ? (k === 'music' ? .5 : .55) : 0, ac.currentTime, .05); };
        set('music', music); set('fx', sound);
        if (ac && still !== held) { held = still; if (still) ac.suspend(); else ac.resume(); }
      }
    };
  })();

  return Snd;
})();
