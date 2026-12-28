/* เพลงและเสียงแจ้งเตือน สังเคราะห์สดด้วย Web Audio ไม่มีไฟล์เสียงและไม่มีเรื่องลิขสิทธิ์
   เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้แตะหน้าจอครั้งแรกเท่านั้น */
{
  const load = (k) => { try { return localStorage.getItem(k) !== 'off'; } catch { return true; } };
  const save = (k, v) => { try { localStorage.setItem(k, v ? 'on' : 'off'); } catch { /* จำค่าไม่ได้ก็ยังใช้ได้ */ } };
  const on = { music: load('imtan-music'), sound: load('imtan-sound') };
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  let ctx, music, effects, noise, next = 0, step = 0;

  function note(out, n, at, long, loud, type = 'sine') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = hz(n);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(loud, at + .012);
    g.gain.exponentialRampToValueAtTime(.0001, at + long);
    o.connect(g).connect(out); o.start(at); o.stop(at + long + .05);
  }
  function brush(at, loud, long, pitch) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = 'highpass'; f.frequency.value = pitch;
    g.gain.setValueAtTime(loud, at); g.gain.exponentialRampToValueAtTime(.0001, at + long);
    s.connect(f).connect(g).connect(music); s.start(at); s.stop(at + long);
  }
  function kick(at) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(110, at); o.frequency.exponentialRampToValueAtTime(42, at + .14);
    g.gain.setValueAtTime(.5, at); g.gain.exponentialRampToValueAtTime(.0001, at + .28);
    o.connect(g).connect(music); o.start(at); o.stop(at + .3);
  }

  /* เพลงโลไฟ 8 ห้องวนไป: คอร์ดอุ่นๆ กลองเบา และทำนองเพนทาโทนิกที่สุ่มนิดหน่อยจึงไม่น่าเบื่อ */
  const EIGHTH = 60 / 76 / 2;
  const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59], [53, 57, 60, 64], [55, 59, 62, 64], [52, 55, 59, 62], [57, 60, 64, 67]];
  const TUNE = [[76, 0, 0, 74, 0, 72, 0, 0], [71, 0, 74, 0, 0, 0, 67, 0], [69, 0, 0, 72, 0, 74, 0, 0], [72, 0, 67, 0, 0, 0, 0, 0], [76, 0, 79, 0, 0, 76, 0, 74], [74, 0, 0, 71, 0, 0, 74, 0], [79, 0, 76, 0, 74, 0, 71, 0], [72, 0, 0, 0, 0, 0, 0, 0]];
  function beat(i, at) {
    const bar = Math.floor(i / 8) % 8, k = i % 8, chord = CHORDS[bar];
    if (k === 0 || k === 5) chord.forEach((n, j) => { note(music, n, at + j * .018, k ? 1.2 : 2.4, k ? .05 : .09, 'triangle'); });
    if (k === 0 || k === 3) note(music, chord[0] - 12, at, 1, .22);
    if (k === 0 || k === 4 || (k === 7 && bar % 2)) kick(at);
    if (k === 2 || k === 6) brush(at, .1, .16, 1800);
    brush(at, k % 2 ? .018 : .035, .05, 7000);
    const n = TUNE[bar][k];
    if (n && Math.random() < .82) { note(music, n, at, .9, .1); note(music, n + 12, at, .35, .02); }
  }
  function ahead() {
    if (!ctx || ctx.state !== 'running' || !on.music || document.hidden) return;
    if (next < ctx.currentTime) next = ctx.currentTime + .08;
    while (next < ctx.currentTime + .35) { beat(step, next + (step % 2 ? EIGHTH * .16 : 0)); next += EIGHTH; step++; }
  }
  const fade = () => { if (ctx) music.gain.setTargetAtTime(on.music && !document.hidden ? .6 : 0, ctx.currentTime, .15); };

  function wake() {
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      ctx = new Audio();
      const warm = ctx.createBiquadFilter(), limit = ctx.createDynamicsCompressor();
      warm.type = 'lowpass'; warm.frequency.value = 2600;
      music = ctx.createGain(); music.gain.value = 0; effects = ctx.createGain(); effects.gain.value = .5;
      music.connect(warm).connect(limit); effects.connect(limit); limit.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      setInterval(ahead, 90);
    }
    if (ctx.state !== 'running') ctx.resume();
    fade();
  }
  ['pointerdown', 'keydown'].forEach((e) => addEventListener(e, wake));
  document.addEventListener('visibilitychange', fade);

  /* [โน้ต, เริ่มที่วินาที, ความยาว, ความดัง] */
  const SOUNDS = {
    tap: [[84, 0, .07, .12]],
    add: [[76, 0, .1, .25], [83, .06, .14, .25]],
    done: [[72, 0, .3, .3], [76, .09, .3, .3], [79, .18, .3, .3], [84, .27, .7, .35]],
    ready: [[79, 0, .8, .5], [84, .18, .8, .5], [88, .36, 1.2, .5], [79, .9, .8, .5], [84, 1.08, .8, .5], [88, 1.26, 1.4, .5]],
    order: [[88, 0, .6, .6], [84, .2, 1, .6], [88, .7, .6, .6], [84, .9, 1.2, .6]],
    error: [[55, 0, .18, .3], [51, .12, .26, .3]],
  };
  window.Sound = {
    on,
    play(name) { if (ctx && on.sound) for (const [n, at, long, loud] of SOUNDS[name]) { note(effects, n, ctx.currentTime + at + .01, long, loud); note(effects, n + 12, ctx.currentTime + at + .01, long * .5, loud * .2); } },
    toggle(key) { on[key] = !on[key]; save('imtan-' + key, on[key]); wake(); return on[key]; },
  };
}
