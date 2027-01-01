/* «СВЕЧА» — Глава I · Сакристия.
   Играбельный прототип: Canvas 2D + Web Audio, без библиотек и внешних файлов. */
(function () {
  'use strict';

  /* =====================================================================
     КОНСТАНТЫ МИРА
     ===================================================================== */
  const W = 1600, H = 900, TAU = Math.PI * 2;
  const FLOOR_TOP = 330;
  const BOUNDS = { x1: 160, x2: 1435, y1: 462, y2: 858 };

  const CFG = {
    walkSpeed: 150, sneakSpeed: 80, runSpeed: 255, monsterSpeed: 100,
    lightRadius: 170, runNoise: 330, gaspNoise: 150, stepNoise: 100,
    breathDist: 150, catchDist: 46, grabTime: 0.32, interactDist: 78,
    placeTime: 0.5, lightTime: 2.0, exitLightTime: 4.0,
    breathDrain: 16.7, breathRecover: 33.34, breathStart: 8, gaspTime: 0.8,
    snuffTime: 2.0, recoverTime: 1.2, wakeTime: 0.9, searchTime: 1.5,
    snuffReach: 46, arriveDist: 11
  };

  const START = {
    player: { x: 800, y: 712 },
    monster: { x: 1342, y: 612 },
    exitCenter: { x: 334, y: 470 }
  };

  const HOLDER_DEFS = [
    { id: 'exit1', x: 238, y: 512, kind: 'exit', label: 'свеча у выхода', hasCandle: true },
    { id: 'exit2', x: 300, y: 550, kind: 'exit', label: 'свеча у выхода', hasCandle: true },
    { id: 'exit3', x: 368, y: 550, kind: 'exit', label: 'свеча у выхода', hasCandle: true },
    { id: 'exit4', x: 430, y: 512, kind: 'exit', label: 'свеча у выхода', hasCandle: true },
    { id: 'circle', x: 612, y: 738, kind: 'circle', label: 'свеча в меловом круге', hasCandle: true },
    { id: 'window', x: 800, y: 520, kind: 'spare', label: 'держатель под окном', hasCandle: false },
    { id: 'candelabra', x: 1192, y: 668, kind: 'spare', label: 'держатель у канделябра', hasCandle: false }
  ];

  const CLUE_DEFS = [
    { id: 'circle', place: 'МЕЛОВОЙ КРУГ', anchor: { x: 612, y: 738 }, x: 792, y: 786, align: 'left',
      title: 'СВЕТ — ЭТО ПРИМАНКА', lines: ['Он не видит. Он идёт на свет.'], size: 37 },
    { id: 'exit', place: 'ВЫХОД', anchor: { x: 334, y: 600 }, x: 334, y: 598, align: 'center',
      title: 'ВЫХОД', lines: ['Четыре свечи у двери —', 'и дверь откроется.'], size: 35 },
    { id: 'window', place: 'ОКНО', anchor: { x: 800, y: 520 }, x: 824, y: 566, align: 'center',
      title: 'ПРИМАНКА', lines: ['Свет — это приманка.', 'Он идёт к огню, что ближе к арке.'], size: 31 },
    { id: 'candelabra', place: 'КАНДЕЛЯБР', anchor: { x: 1192, y: 668 }, x: 1214, y: 704, align: 'center',
      title: 'ОН СЛЫШИТ', lines: ['Он слышит бег.', 'И слышит, как ты дышишь рядом.'], size: 32 }
  ];

  /* =====================================================================
     УТИЛИТЫ
     ===================================================================== */
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  const $ = (id) => document.getElementById(id);

  /* =====================================================================
     ЗВУК: только синтез Web Audio, без файлов
     ===================================================================== */
  const Sound = {
    ctx: null, master: null, ready: false, muted: false,
    noiseBuf: null, droneGain: null, windGain: null, shimGain: null,
    crackleT: 0, heartT: 0, lastVol: 0.05,

    init() {
      if (this.ready) { this.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch (e) { return; }
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(c.destination);

      // буфер белого шума (2 с)
      const len = Math.floor(c.sampleRate * 2);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // низкий гул комнаты
      const droneFilter = c.createBiquadFilter();
      droneFilter.type = 'lowpass'; droneFilter.frequency.value = 170; droneFilter.Q.value = 0.8;
      this.droneGain = c.createGain(); this.droneGain.gain.value = 0.085;
      droneFilter.connect(this.droneGain); this.droneGain.connect(this.master);
      [[48.5, 'sine', 0.5], [73.2, 'sine', 0.32], [97.1, 'triangle', 0.13], [145.8, 'sine', 0.05]].forEach(function (o) {
        const osc = c.createOscillator(); osc.type = o[1]; osc.frequency.value = o[0];
        const g = c.createGain(); g.gain.value = o[2];
        osc.connect(g); g.connect(droneFilter); osc.start();
        const lfo = c.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.11;
        const lg = c.createGain(); lg.gain.value = o[0] * 0.004;
        lfo.connect(lg); lg.connect(osc.frequency); lfo.start();
      });

      // сквозняк
      const windSrc = c.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
      const windF = c.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 290; windF.Q.value = 0.7;
      this.windGain = c.createGain(); this.windGain.gain.value = 0.032;
      windSrc.connect(windF); windF.connect(this.windGain); this.windGain.connect(this.master); windSrc.start();
      const windLfo = c.createOscillator(); windLfo.frequency.value = 0.09;
      const windLg = c.createGain(); windLg.gain.value = 110;
      windLfo.connect(windLg); windLg.connect(windF.frequency); windLfo.start();

      // тонкий холодный «звон» стекла
      const shSrc = c.createBufferSource(); shSrc.buffer = buf; shSrc.loop = true;
      const shF = c.createBiquadFilter(); shF.type = 'bandpass'; shF.frequency.value = 3200; shF.Q.value = 9;
      this.shimGain = c.createGain(); this.shimGain.gain.value = 0.007;
      shSrc.connect(shF); shF.connect(this.shimGain); this.shimGain.connect(this.master); shSrc.start();

      this.ready = true;
    },

    resume() {
      if (this.ready && this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    },

    setMuted(m) {
      this.muted = m;
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(m ? 0 : 0.85, t, 0.04);
    },

    tone(o) {
      if (!this.ready) return;
      const c = this.ctx, t0 = c.currentTime + (o.delay || 0), dur = o.dur || 0.15;
      const osc = c.createOscillator(); osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.freq, t0);
      if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + dur);
      const g = c.createGain(); const vol = Math.max(0.0002, o.vol || 0.1), att = o.attack == null ? 0.008 : o.attack;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + att);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      let out = osc;
      if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); out = f; }
      out.connect(g); g.connect(this.master); osc.start(t0); osc.stop(t0 + dur + 0.05);
    },

    noise(o) {
      if (!this.ready) return;
      const c = this.ctx, t0 = c.currentTime + (o.delay || 0), dur = o.dur || 0.2;
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      src.playbackRate.value = o.rate || 1;
      const f = c.createBiquadFilter(); f.type = o.type || 'bandpass';
      f.frequency.setValueAtTime(o.freq || 800, t0); f.Q.value = o.q == null ? 1 : o.q;
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqEnd), t0 + dur);
      const g = c.createGain(); const vol = Math.max(0.0002, o.vol || 0.1), att = o.attack == null ? 0.006 : o.attack;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + att);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.06);
    },

    playerStep(mode) {
      if (mode === 'run') {
        this.noise({ dur: 0.085, vol: 0.2, type: 'bandpass', freq: 520, q: 1.1, attack: 0.004 });
        this.tone({ freq: 82, freqEnd: 48, dur: 0.09, type: 'sine', vol: 0.15 });
      } else if (mode === 'sneak') {
        this.noise({ dur: 0.07, vol: 0.028, type: 'lowpass', freq: 420, q: 0.6, attack: 0.02 });
      } else {
        this.noise({ dur: 0.075, vol: 0.085, type: 'lowpass', freq: 360, q: 0.8, attack: 0.008 });
        this.tone({ freq: 68, freqEnd: 44, dur: 0.075, type: 'sine', vol: 0.055 });
      }
    },

    monsterStep(close) {
      const v = 0.045 + close * 0.12;
      this.noise({ dur: 0.26, vol: v, type: 'bandpass', freq: 190, freqEnd: 120, q: 0.7, attack: 0.06 });
      this.noise({ delay: 0.04, dur: 0.2, vol: v * 0.5, type: 'bandpass', freq: 950, freqEnd: 620, q: 2.2, attack: 0.05 });
      this.tone({ freq: 56, freqEnd: 38, dur: 0.24, type: 'sine', vol: 0.04 + close * 0.09, delay: 0.02 });
    },

    matchStrike() {
      this.noise({ dur: 0.26, vol: 0.085, type: 'bandpass', freq: 2600, freqEnd: 3900, q: 2.2, attack: 0.03 });
      this.tone({ freq: 1600, freqEnd: 2300, dur: 0.07, type: 'triangle', vol: 0.025, delay: 0.05 });
    },
    ignite() {
      this.noise({ dur: 0.42, vol: 0.1, type: 'bandpass', freq: 850, freqEnd: 2100, q: 1.2, attack: 0.06 });
      this.tone({ freq: 523, freqEnd: 660, dur: 0.4, type: 'triangle', vol: 0.055, delay: 0.03 });
      this.tone({ freq: 990, dur: 0.55, type: 'sine', vol: 0.025, delay: 0.09 });
    },
    place() {
      this.noise({ dur: 0.06, vol: 0.11, type: 'bandpass', freq: 640, q: 3, attack: 0.003 });
      this.tone({ freq: 190, freqEnd: 130, dur: 0.08, type: 'triangle', vol: 0.09 });
    },
    snuff() {
      this.tone({ freq: 1900, dur: 0.03, type: 'square', vol: 0.085, lp: 3400 });
      this.tone({ freq: 1250, dur: 0.055, type: 'square', vol: 0.075, delay: 0.035, lp: 3000 });
      this.noise({ dur: 0.5, vol: 0.115, type: 'bandpass', freq: 2400, freqEnd: 900, q: 1.4, attack: 0.03 });
      this.tone({ freq: 74, freqEnd: 42, dur: 0.32, type: 'sine', vol: 0.15 });
    },
    wake() {
      this.tone({ freq: 58, freqEnd: 38, dur: 1.0, type: 'sawtooth', vol: 0.075, attack: 0.25, lp: 190 });
      this.noise({ dur: 0.9, vol: 0.07, type: 'bandpass', freq: 260, freqEnd: 160, q: 0.8, attack: 0.3 });
      this.tone({ freq: 444, freqEnd: 330, dur: 0.9, type: 'sine', vol: 0.02, attack: 0.3, delay: 0.1 });
    },
    gasp() {
      this.noise({ dur: 0.72, vol: 0.19, type: 'bandpass', freq: 620, freqEnd: 1750, q: 2.4, attack: 0.09 });
      this.noise({ delay: 0.1, dur: 0.55, vol: 0.08, type: 'bandpass', freq: 1400, freqEnd: 2300, q: 3.5, attack: 0.12 });
      this.tone({ freq: 250, freqEnd: 390, dur: 0.5, type: 'triangle', vol: 0.03, attack: 0.1 });
    },
    clue() {
      this.tone({ freq: 784, dur: 0.9, type: 'sine', vol: 0.045, attack: 0.03 });
      this.tone({ freq: 1175, dur: 0.8, type: 'sine', vol: 0.028, delay: 0.09 });
      this.tone({ freq: 1568, dur: 0.7, type: 'sine', vol: 0.018, delay: 0.18 });
    },
    caught() {
      this.noise({ dur: 1.1, vol: 0.34, type: 'lowpass', freq: 1400, freqEnd: 110, q: 1.2, attack: 0.02 });
      this.noise({ dur: 0.5, vol: 0.2, type: 'bandpass', freq: 780, freqEnd: 240, q: 1.6, attack: 0.02 });
      this.tone({ freq: 62, freqEnd: 30, dur: 1.2, type: 'sine', vol: 0.36 });
      this.tone({ freq: 196, freqEnd: 110, dur: 1.0, type: 'sawtooth', vol: 0.07, lp: 420, attack: 0.02 });
    },
    victory() {
      const notes = [146.83, 220.0, 293.66, 369.99, 440.0, 587.33];
      notes.forEach((f, i) => {
        this.tone({ freq: f, dur: 3.4, type: i < 2 ? 'sine' : 'triangle', vol: 0.075 / (1 + i * 0.22), attack: 0.35, delay: i * 0.17, lp: 1800 });
        this.tone({ freq: f * 2, dur: 2.4, type: 'sine', vol: 0.022 / (1 + i * 0.3), attack: 0.5, delay: 0.35 + i * 0.2 });
      });
      this.noise({ dur: 1.6, vol: 0.11, type: 'bandpass', freq: 420, freqEnd: 1500, q: 0.9, attack: 0.7 });
    },
    heart(strength) {
      const v = clamp(strength, 0.02, 0.34);
      this.tone({ freq: 58, freqEnd: 36, dur: 0.16, type: 'sine', vol: v, delay: 0 });
      this.tone({ freq: 50, freqEnd: 32, dur: 0.2, type: 'sine', vol: v * 0.72, delay: 0.17 });
    },
    crackle(vol) {
      const f = 1100 + Math.random() * 2200;
      this.noise({ dur: 0.018 + Math.random() * 0.03, vol: vol, type: 'highpass', freq: f, q: 0.7, attack: 0.002 });
      if (Math.random() < 0.18) this.tone({ freq: 240 + Math.random() * 300, dur: 0.035, type: 'triangle', vol: vol * 0.8 });
    },

    // Непрерывное сопровождение: гул, треск свечей, сердцебиение.
    tick(dt, info) {
      if (!this.ready) return;
      const c = this.ctx, now = c.currentTime;
      const active = info.active;
      const close = active ? clamp(info.close || 0, 0, 1) : 0;
      const droneBase = info.winning ? 0.018 : (active ? 0.085 : 0.05);
      this.droneGain.gain.setTargetAtTime(droneBase * (1 - 0.76 * close), now, 0.22);
      this.windGain.gain.setTargetAtTime((info.winning ? 0.012 : 0.03) * (1 - 0.65 * close), now, 0.3);
      this.shimGain.gain.setTargetAtTime(close > 0.05 ? 0.002 : 0.007, now, 0.4);

      if (active && info.litCount > 0) {
        this.crackleT -= dt * (0.55 + info.litCount * 0.75);
        if (this.crackleT <= 0) {
          this.crackleT = 0.065 + Math.random() * 0.32;
          this.crackle(0.016 + Math.random() * 0.032);
        }
      } else { this.crackleT = 0; }

      if (active && close > 0.03) {
        this.heartT -= dt;
        if (this.heartT <= 0) {
          this.heartT = lerp(1.0, 0.44, close);
          this.heart(0.06 + 0.24 * close);
        }
      } else { this.heartT = 0; }
    }
  };

  /* =====================================================================
     СОСТОЯНИЕ ИГРЫ
     ===================================================================== */
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const stage = $('stage');

  let screen = 'title';                  // title | playing | paused | journal | caught | death | winning | victory
  let journalReturn = 'playing';
  let holders = [], clues = [], particles = [];
  let player, monster;
  let runTime = 0, worldTime = 0, attempts = 1, known = new Set();
  let muted = false, caughtT = 0, winT = 0, toastT = 0, litCounter = 0;
  let winStats = { time: 0, attempts: 1, clues: 0 };
  let lastCtxSig = '';
  const keys = new Set();

  function makeHolders() {
    return HOLDER_DEFS.map(function (d, i) {
      return {
        id: d.id, x: d.x, y: d.y, kind: d.kind, label: d.label,
        hasCandle: d.hasCandle, lit: false, litT: 0, flameSeed: 1.7 + i * 2.13,
        snuffFx: 0, justLit: 0, litSeq: 0
      };
    });
  }

  function resetRoom() {
    holders = makeHolders();
    clues = CLUE_DEFS.map(function (c) {
      return { id: c.id, alpha: 0, wasKnown: known.has(c.id), pulse: 0 };
    });
    player = {
      x: START.player.x, y: START.player.y, facing: 1, vx: 0, vy: 0,
      moving: false, mode: 'walk', phase: 0, stepT: 0, breath: 100,
      holding: false, gasp: 0, qForced: false, action: null, spare: 1,
      breathNoiseT: 0, gaspAnimated: 0
    };
    monster = {
      x: START.monster.x, y: START.monster.y, homeX: START.monster.x, homeY: START.monster.y,
      facing: -1, state: 'statue', t: 0, targetId: null, noiseX: 0, noiseY: 0, noiseKind: '',
      phase: 0, moving: false, stepT: 0, walkBlend: 0, armReach: 0, lean: 0, searchSeed: 0,
      grabT: 0, cheer: 0
    };
    particles = [];
    runTime = 0; caughtT = 0; winT = 0; litCounter = 0;
  }

  /* =====================================================================
     ЭКРАНЫ, ДНЕВНИК, ТОСТ
     ===================================================================== */
  const SCREEN_IDS = { title: 'title', paused: 'pause', journal: 'journal', death: 'death', victory: 'victory' };

  function setScreen(name) {
    screen = name;
    Object.keys(SCREEN_IDS).forEach(function (k) {
      const el = $(SCREEN_IDS[k]);
      if (el) el.classList.toggle('hidden', k !== name);
    });
    const caught = name === 'caught';
    const won = name === 'winning' || name === 'victory';
    const uiOff = name === 'title' || name === 'death' || name === 'victory';
    stage.classList.toggle('catching', caught);
    stage.classList.toggle('won', won);
    stage.classList.toggle('ui-off', uiOff);
    if (name === 'journal') buildJournal();
    if (name === 'victory') fillVictory();
    if (name !== 'playing' && name !== 'caught') keys.clear();
    lastCtxSig = '';
    updateHud(true);
  }

  function fillVictory() {
    $('winTime').textContent = fmtTime(winStats.time);
    $('winAttempts').textContent = String(winStats.attempts);
    $('winClues').textContent = winStats.clues + ' / 4';
  }

  function buildJournal() {
    const list = $('journalList');
    list.innerHTML = '';
    CLUE_DEFS.forEach(function (def) {
      const got = known.has(def.id);
      const div = document.createElement('div');
      div.className = 'jEntry' + (got ? '' : ' locked');
      const place = document.createElement('div'); place.className = 'jPlace'; place.textContent = def.place;
      const text = document.createElement('div'); text.className = 'jText';
      text.textContent = got ? def.lines.join(' ') : '???';
      div.appendChild(place); div.appendChild(text); list.appendChild(div);
    });
  }

  function openJournal(from) {
    journalReturn = from;
    setScreen('journal');
  }
  function closeJournal() {
    setScreen(journalReturn || 'playing');
  }

  function showToast() {
    toastT = 2.9;
    $('toast').classList.add('show');
  }

  function toggleMute() {
    muted = !muted;
    Sound.setMuted(muted);
    $('muteTag').classList.toggle('show', muted);
    const foot = document.querySelector('.titleFoot');
    if (foot) foot.innerHTML = muted ? 'Звук выключен · <b>M</b> — включить' : 'Звук включён · <b>M</b> — выключить';
  }

  function startNewRun(clearJournal) {
    if (clearJournal) { known = new Set(); attempts = 1; }
    keys.clear();
    resetRoom();
    $('toast').classList.remove('show');
    setScreen('playing');
    Sound.init(); Sound.resume();
  }

  function restartAfterDeath() {
    attempts++;
    keys.clear();
    resetRoom();
    $('toast').classList.remove('show');
    setScreen('playing');
    Sound.resume();
  }

  /* =====================================================================
     ВВОД
     ===================================================================== */
  const MOVE_KEYS = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0]
  };
  const MODIFIER_KEYS = ['Tab', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
    'MetaLeft', 'MetaRight', 'CapsLock', 'ContextMenu', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'];
  const PREVENT_CODES = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];

  window.addEventListener('keydown', function (e) {
    const code = e.code;
    if (PREVENT_CODES.indexOf(code) >= 0) e.preventDefault();
    if (e.repeat) { keys.add(code); return; }
    keys.add(code);
    Sound.init(); Sound.resume();
    if (code === 'KeyM') { toggleMute(); return; }
    handleKey(code);
  });
  window.addEventListener('keyup', function (e) { keys.delete(e.code); });
  window.addEventListener('blur', function () { keys.clear(); });
  // На случай, если фокус ушёл на кнопки/оверлеи — мышь не нужна, но клик по окну возвращает звук.
  window.addEventListener('pointerdown', function () { Sound.init(); Sound.resume(); });

  function handleKey(code) {
    if (screen === 'title') {
      if (MODIFIER_KEYS.indexOf(code) >= 0) return;
      startNewRun(true);
      return;
    }
    if (screen === 'playing') {
      if (code === 'Escape') { setScreen('paused'); }
      else if (code === 'KeyI') { openJournal('playing'); }
      else if (code === 'KeyE') { tryInteract(); }
      return;
    }
    if (screen === 'paused') {
      if (code === 'Escape' || code === 'Enter') { setScreen('playing'); }
      else if (code === 'KeyR') { keys.clear(); resetRoom(); $('toast').classList.remove('show'); setScreen('playing'); }
      else if (code === 'KeyI') { openJournal('paused'); }
      return;
    }
    if (screen === 'journal') {
      if (code === 'KeyI' || code === 'Escape' || code === 'Enter') closeJournal();
      return;
    }
    if (screen === 'death') {
      if (code === 'KeyR' || code === 'Enter' || code === 'Space') restartAfterDeath();
      else if (code === 'KeyI') openJournal('death');
      return;
    }
    if (screen === 'victory') {
      if (code === 'KeyR' || code === 'Enter' || code === 'Space') startNewRun(false);
      return;
    }
  }

  /* =====================================================================
     ОБЩИЕ ИГРОВЫЕ ПОМОЩНИКИ
     ===================================================================== */
  function holderById(id) {
    for (let i = 0; i < holders.length; i++) if (holders[i].id === id) return holders[i];
    return null;
  }
  function litCount() {
    let n = 0; for (let i = 0; i < holders.length; i++) if (holders[i].lit) n++; return n;
  }
  function exitLitCount() {
    let n = 0; for (let i = 0; i < holders.length; i++) if (holders[i].kind === 'exit' && holders[i].lit) n++; return n;
  }
  function monsterActive() {
    return monster.state !== 'statue' && monster.state !== 'caught';
  }
  function isSilent() {
    return player.holding && player.breath > 0 && player.gasp <= 0;
  }
  function nearestActionable(px, py, maxD) {
    let best = null, bd = maxD;
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      let ok = false;
      if (!h.hasCandle) ok = player.spare > 0;
      else if (!h.lit) ok = true;
      if (!ok) continue;
      const d = dist(px, py, h.x, h.y);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }
  function addParticle(p) {
    if (particles.length > 420) particles.shift();
    particles.push(p);
  }
  function spawnBurst(type, x, y, n, opt) {
    opt = opt || {};
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = (opt.spMin || 10) + Math.random() * ((opt.spMax || 60) - (opt.spMin || 10));
      const life = (opt.lifeMin || 0.4) + Math.random() * ((opt.lifeMax || 1.2) - (opt.lifeMin || 0.4));
      addParticle({
        type: type, x: x + (Math.random() - 0.5) * (opt.spread || 8), y: y + (Math.random() - 0.5) * (opt.spread || 8) * 0.5,
        vx: Math.cos(a) * sp * (opt.vxScale == null ? 1 : opt.vxScale), vy: Math.sin(a) * sp - (opt.rise || 0),
        life: life, maxLife: life, size: (opt.sizeMin || 2) + Math.random() * ((opt.sizeMax || 7) - (opt.sizeMin || 2)),
        seed: Math.random() * 100
      });
    }
  }
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      if (p.type === 'smoke') {
        p.vx *= (1 - dt * 0.8); p.vy -= 14 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.type === 'ember') {
        p.vx += Math.sin(worldTime * 6 + p.seed) * 22 * dt; p.vy -= 18 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.type === 'wax') {
        p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else if (p.type === 'spark') {
        p.vx *= (1 - dt * 2.2); p.vy *= (1 - dt * 2.2); p.vy -= 8 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      } else {
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    }
  }

  /* =====================================================================
     ИГРОК
     ===================================================================== */
  function tryInteract() {
    if (screen !== 'playing' || player.action || player.holding) return;
    const h = nearestActionable(player.x, player.y, CFG.interactDist);
    if (!h) return;
    if (!h.hasCandle) {
      if (player.spare <= 0) return;
      player.action = { type: 'place', holderId: h.id, t: 0, dur: CFG.placeTime };
      player.facing = h.x >= player.x ? 1 : -1;
    } else if (!h.lit) {
      player.action = { type: 'light', holderId: h.id, t: 0, dur: h.kind === 'exit' ? CFG.exitLightTime : CFG.lightTime };
      player.facing = h.x >= player.x ? 1 : -1;
      Sound.matchStrike();
    }
  }

  function finishAction() {
    const a = player.action;
    player.action = null;
    if (!a) return;
    const h = holderById(a.holderId);
    if (!h) return;
    if (a.type === 'place') {
      if (h.hasCandle) return;
      h.hasCandle = true; player.spare = Math.max(0, player.spare - 1);
      h.justLit = 0; h.lit = false;
      Sound.place();
      spawnBurst('spark', h.x, h.y - 22, 5, { spMax: 25, lifeMax: 0.45, sizeMax: 2.4 });
    } else if (a.type === 'light') {
      if (!h.hasCandle || h.lit) return;
      h.lit = true; h.litT = 0; h.justLit = 1; h.snuffFx = 0; h.litSeq = ++litCounter;
      Sound.ignite();
      spawnBurst('spark', h.x, h.y - 58, 14, { spMin: 20, spMax: 95, rise: 20, lifeMin: 0.25, lifeMax: 0.8, sizeMin: 1.5, sizeMax: 3.5, spread: 10 });
    }
  }

  function emitGasp() {
    player.gasp = CFG.gaspTime;
    player.gaspAnimated = CFG.gaspTime;
    player.action = null;
    Sound.gasp();
    emitNoise(player.x, player.y, CFG.gaspNoise, 'gasp');
  }

  function updatePlayer(dt) {
    const qDown = keys.has('KeyQ');
    if (!qDown) player.qForced = false;

    // Затаивание и дыхание
    if (player.holding) {
      if (!qDown) {
        player.holding = false;
        emitGasp();
      } else {
        player.breath = Math.max(0, player.breath - CFG.breathDrain * dt);
        if (player.breath <= 0) {
          player.holding = false;
          player.qForced = true;
          emitGasp();
        }
      }
    } else {
      if (qDown && !player.qForced && player.gasp <= 0 && player.breath > CFG.breathStart) {
        player.holding = true;
        player.action = null;
        player.vx = 0; player.vy = 0;
      } else {
        player.breath = Math.min(100, player.breath + CFG.breathRecover * dt);
      }
    }
    if (player.gasp > 0) player.gasp = Math.max(0, player.gasp - dt);

    // Направление движения
    let mx = 0, my = 0;
    for (const code in MOVE_KEYS) {
      if (keys.has(code)) { mx += MOVE_KEYS[code][0]; my += MOVE_KEYS[code][1]; }
    }
    if (mx || my) {
      const len = Math.hypot(mx, my); mx /= len; my /= len;
    }

    // Движение отменяет зажигание/установку
    if (player.action && (mx || my || player.holding)) {
      player.action = null;
    }

    player.moving = false; player.vx = 0; player.vy = 0;
    if (!player.holding && (mx || my) && !player.action) {
      let mode = 'walk', speed = CFG.walkSpeed;
      if (keys.has('Space')) { mode = 'run'; speed = CFG.runSpeed; }
      else if (keys.has('ShiftLeft') || keys.has('ShiftRight')) { mode = 'sneak'; speed = CFG.sneakSpeed; }
      if (player.gasp > 0) speed *= 0.82;
      player.vx = mx * speed; player.vy = my * speed;
      player.x = clamp(player.x + player.vx * dt, BOUNDS.x1, BOUNDS.x2);
      player.y = clamp(player.y + player.vy * dt, BOUNDS.y1, BOUNDS.y2);
      player.moving = true; player.mode = mode;
      if (Math.abs(mx) > 0.05) player.facing = mx > 0 ? 1 : -1;
      player.phase += dt * (mode === 'run' ? 12.5 : mode === 'sneak' ? 6.5 : 9.2);

      // Шаги и шум
      if (player.stepT <= 0) {
        if (!(player.stepT < 0 && !player.everMoved)) { /* первый шаг тоже звучит */ }
        player.stepT = mode === 'run' ? 0.27 : mode === 'sneak' ? 0.56 : 0.4;
        Sound.playerStep(mode);
        if (mode === 'run') {
          emitNoise(player.x, player.y, CFG.runNoise, 'run');
          spawnBurst('dust', player.x, player.y - 2, 2, { spMax: 20, lifeMax: 0.45, sizeMax: 5, sizeMin: 2 });
        } else if (mode === 'walk') {
          emitNoise(player.x, player.y, CFG.stepNoise, 'step');
        }
      } else {
        player.stepT -= dt;
      }
    } else {
      player.stepT = Math.min(player.stepT, 0);
    }
    player.everMoved = true;

    // Прогресс действия
    if (player.action) {
      const h = holderById(player.action.holderId);
      if (!h || (!h.hasCandle && player.action.type === 'light') || (h.hasCandle && player.action.type === 'place') || h.lit) {
        player.action = null;
      } else {
        player.action.t += dt;
        if (player.action.t >= player.action.dur) finishAction();
      }
    }

    // Дыхание выдаёт рядом с Плакальщиком (если не затаился)
    player.breathNoiseT -= dt;
    const st = monster.state;
    if (!isSilent() && player.gasp <= 0 && st !== 'statue' && st !== 'wake' && st !== 'snuff' && st !== 'recover' && st !== 'caught') {
      if (dist(player.x, player.y, monster.x, monster.y) < CFG.breathDist && player.breathNoiseT <= 0) {
        emitNoise(player.x, player.y, CFG.breathDist + 4, 'breath');
        player.breathNoiseT = 0.32;
      }
    }
  }

  /* =====================================================================
     ПЛАКАЛЬЩИК
     ===================================================================== */
  function emitNoise(x, y, radius, kind) {
    if (screen !== 'playing') return;
    const st = monster.state;
    if (st === 'statue' || st === 'wake' || st === 'snuff' || st === 'recover' || st === 'caught') return;
    if (dist(monster.x, monster.y, x, y) > radius) return;
    monster.noiseX = x; monster.noiseY = y; monster.noiseKind = kind;
    if (st !== 'investigate') {
      monster.state = 'investigate';
      monster.targetId = null;
    }
  }

  // Цель Плакальщика — горящая свеча, ближайшая к его арке (дому).
  // Поэтому круг всегда ближе выходных свечей, а держатели под окном
  // и у канделябра — ближе круга: это и делает их приманками.
  function chooseNextGoal() {
    let best = null, bd = 1e9;
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      if (!h.lit) continue;
      const d = dist(h.x, h.y, monster.homeX, monster.homeY);
      if (d < bd) { bd = d; best = h; }
    }
    if (best) {
      monster.state = 'seek'; monster.targetId = best.id; monster.t = 0;
    } else {
      monster.state = 'return'; monster.targetId = null;
    }
  }

  // Оставлено для отладки/тестов: ближайший горящий держатель.
  function nearestLitHolder(x, y) {
    let best = null, bd = 1e9;
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      if (!h.lit) continue;
      const d = dist(x, y, h.x, h.y);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  function moveMonsterToward(tx, ty, dt, stopDist) {
    const dx = tx - monster.x, dy = ty - monster.y, d = Math.hypot(dx, dy);
    if (d <= stopDist + 0.001) return true;
    const step = Math.min(d - stopDist, CFG.monsterSpeed * dt);
    monster.x = clamp(monster.x + dx / d * step, BOUNDS.x1, BOUNDS.x2);
    monster.y = clamp(monster.y + dy / d * step, BOUNDS.y1 - 20, BOUNDS.y2 + 8);
    if (Math.abs(dx) > 5) monster.facing = dx > 0 ? 1 : -1;
    monster.phase += dt * 5.9 * clamp(step / Math.max(dt * CFG.monsterSpeed, 0.0001), 0, 1);
    monster.moving = true;
    monster.stepT -= dt;
    if (monster.stepT <= 0) {
      monster.stepT = 0.56;
      const dd = dist(monster.x, monster.y, player.x, player.y);
      Sound.monsterStep(clamp(1 - dd / 720, 0, 1));
      spawnBurst('dust', monster.x, monster.y - 2, 3, { spMax: 26, lifeMax: 0.6, sizeMin: 3, sizeMax: 7 });
    }
    return false;
  }

  function finishSnuff(h) {
    h.lit = false; h.justLit = 0; h.snuffFx = 1;
    const fx = h.x, fy = h.y - 54;
    Sound.snuff();
    spawnBurst('smoke', fx, fy, 13, { spMin: 6, spMax: 26, rise: 24, vxScale: 0.8, vyScale: 0.25, lifeMin: 1.0, lifeMax: 2.4, sizeMin: 7, sizeMax: 17, spread: 6 });
    spawnBurst('wax', fx, fy + 8, 10, { spMin: 20, spMax: 90, rise: 30, lifeMin: 0.5, lifeMax: 0.95, sizeMin: 2, sizeMax: 5, spread: 8 });
    spawnBurst('ember', fx, fy, 5, { spMin: 8, spMax: 30, rise: 20, lifeMin: 0.4, lifeMax: 0.9, sizeMin: 1.2, sizeMax: 2.4, spread: 5 });
  }

  function updateMonster(dt) {
    monster.moving = false;
    const m = monster;

    if (m.state === 'statue') {
      if (litCount() > 0) {
        m.state = 'wake'; m.t = CFG.wakeTime; m.targetId = null;
        Sound.wake();
        spawnBurst('ember', m.x - 12 * m.facing, m.y - 270, 16, { spMin: 12, spMax: 46, rise: 30, lifeMin: 0.5, lifeMax: 1.3, sizeMin: 1.6, sizeMax: 3.2, spread: 30 });
        spawnBurst('smoke', m.x, m.y - 250, 5, { spMin: 4, spMax: 16, rise: 10, lifeMin: 0.8, lifeMax: 1.6, sizeMin: 8, sizeMax: 14, spread: 20 });
      }
      return;
    }

    switch (m.state) {
      case 'wake': {
        m.t -= dt;
        if (m.t <= 0) chooseNextGoal();
        break;
      }
      case 'seek': {
        const h = holderById(m.targetId);
        if (!h || !h.lit) { chooseNextGoal(); break; }
        const arrived = moveMonsterToward(h.x, h.y, dt, CFG.snuffReach);
        if (arrived) {
          m.state = 'snuff'; m.t = CFG.snuffTime; m.targetId = h.id;
          if (Math.abs(h.x - m.x) > 3) m.facing = h.x > m.x ? 1 : -1;
        }
        break;
      }
      case 'snuff': {
        m.t -= dt;
        const h = holderById(m.targetId);
        if (h) m.facing = h.x >= m.x ? 1 : -1;
        if (m.t <= 0) {
          if (h && h.lit) finishSnuff(h);
          m.state = 'recover'; m.t = CFG.recoverTime;
        }
        break;
      }
      case 'recover': {
        m.t -= dt;
        if (m.t <= 0) chooseNextGoal();
        break;
      }
      case 'investigate': {
        const arrived = moveMonsterToward(m.noiseX, m.noiseY, dt, 8);
        if (arrived) {
          m.state = 'search'; m.t = CFG.searchTime; m.searchSeed = Math.random() * 10;
        }
        break;
      }
      case 'search': {
        m.t -= dt;
        if (m.t <= 0) chooseNextGoal();
        break;
      }
      case 'return': {
        const arrived = moveMonsterToward(m.homeX, m.homeY, dt, 6);
        if (arrived) {
          m.state = 'statue'; m.t = 0; m.targetId = null;
          spawnBurst('dust', m.x, m.y - 3, 6, { spMax: 22, lifeMax: 0.8, sizeMin: 3, sizeMax: 7 });
        }
        break;
      }
    }

    // Анимационные сглаживания
    m.walkBlend += ((m.moving ? 1 : 0) - m.walkBlend) * Math.min(1, dt * 7);
    const wantReach = (m.state === 'seek' || m.state === 'snuff' || m.state === 'investigate' || m.state === 'search') ? 1 : 0;
    m.armReach += (wantReach - m.armReach) * Math.min(1, dt * 5.5);
    const wantLean = m.state === 'snuff' ? 1 : (m.state === 'wake' ? -0.4 : (m.state === 'search' ? 0.55 : 0));
    m.lean += (wantLean - m.lean) * Math.min(1, dt * 4.5);

    // Поимка: вплотную и не затаился. Даём мгновение (grabTime), чтобы отскочить.
    if (screen === 'playing' && !isSilent() && dist(player.x, player.y, m.x, m.y) < CFG.catchDist) {
      m.grabT += dt;
      if (m.grabT >= CFG.grabTime) triggerCatch();
    } else {
      m.grabT = 0;
    }
  }

  function triggerCatch() {
    if (screen !== 'playing') return;
    player.action = null;
    player.holding = false;
    caughtT = 1.15;
    setScreen('caught');
    Sound.caught();
    spawnBurst('wax', monster.x, monster.y - 150, 26, { spMin: 40, spMax: 220, rise: 60, lifeMin: 0.5, lifeMax: 1.1, sizeMin: 3, sizeMax: 9, spread: 50 });
  }

  /* =====================================================================
     ПОДСКАЗКИ И ПОБЕДА
     ===================================================================== */
  function updateClues(dt) {
    for (let i = 0; i < clues.length; i++) {
      const c = clues[i], def = CLUE_DEFS[i];
      let lit = false;
      for (let j = 0; j < holders.length; j++) {
        const h = holders[j];
        if (h.lit && dist(h.x, h.y, def.anchor.x, def.anchor.y) <= CFG.lightRadius) { lit = true; break; }
      }
      if (lit) c.alpha = Math.min(1, c.alpha + dt / 0.8);
      else c.alpha = Math.max(0, c.alpha - dt / 1.1);
      if (c.alpha >= 0.9 && !known.has(c.id)) {
        known.add(c.id);
        c.pulse = 1;
        Sound.clue();
        showToast();
      }
      c.pulse = Math.max(0, c.pulse - dt * 0.8);
      c.lit = lit;
    }
  }

  function checkVictory() {
    if (exitLitCount() === 4) {
      winStats.time = runTime;
      winStats.attempts = attempts;
      winStats.clues = known.size;
      winT = 1.35;
      player.action = null; player.holding = false;
      setScreen('winning');
      stage.classList.add('won');
      Sound.victory();
      spawnBurst('spark', 334, 250, 46, { spMin: 40, spMax: 260, rise: 20, lifeMin: 0.6, lifeMax: 1.6, sizeMin: 2, sizeMax: 5, spread: 170 });
    }
  }

  /* =====================================================================
     ФОН КОМНАТЫ (рисуется один раз в offscreen-canvas)
     ===================================================================== */
  let bgCanvas = null, grainCanvas = null, vignetteCanvas = null;
  const dust = [];

  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }

  function gothicPath(g, cx, halfW, bottom, springY, apexY) {
    g.beginPath();
    g.moveTo(cx - halfW, bottom);
    g.lineTo(cx - halfW, springY);
    g.bezierCurveTo(cx - halfW, springY - (springY - apexY) * 0.58, cx - halfW * 0.62, apexY + (springY - apexY) * 0.16, cx, apexY);
    g.bezierCurveTo(cx + halfW * 0.62, apexY + (springY - apexY) * 0.16, cx + halfW, springY - (springY - apexY) * 0.58, cx + halfW, springY);
    g.lineTo(cx + halfW, bottom);
    g.closePath();
  }

  function buildBackground() {
    bgCanvas = document.createElement('canvas'); bgCanvas.width = W; bgCanvas.height = H;
    const g = bgCanvas.getContext('2d');
    const rnd = mulberry32(90210);

    /* --- стена --- */
    let gr = g.createLinearGradient(0, 0, 0, FLOOR_TOP);
    gr.addColorStop(0, '#060b0e'); gr.addColorStop(0.45, '#10191e'); gr.addColorStop(1, '#182327');
    g.fillStyle = gr; g.fillRect(0, 0, W, FLOOR_TOP);

    // каменная кладка
    for (let row = 0, y = 8; y < FLOOR_TOP; y += 31, row++) {
      if (rnd() < 0.75) {
        g.fillStyle = 'rgba(' + (90 + Math.floor(rnd() * 50)) + ',' + (125 + Math.floor(rnd() * 45)) + ',' + (135 + Math.floor(rnd() * 35)) + ',' + (0.018 + rnd() * 0.035) + ')';
        const off = (row % 2) * 43;
        for (let x = -off; x < W; x += 86) {
          if (rnd() < 0.4) g.fillRect(x + 2, y + 1, 82, 29);
        }
      }
      g.strokeStyle = 'rgba(130,165,170,0.045)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      const off = (row % 2) * 43;
      g.strokeStyle = 'rgba(5,10,12,0.3)';
      for (let x = -off; x < W; x += 86) {
        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 31); g.stroke();
      }
    }
    // тёмные боковые зоны стены
    let side = g.createLinearGradient(0, 0, W, 0);
    side.addColorStop(0, 'rgba(0,0,0,.6)'); side.addColorStop(0.22, 'rgba(0,0,0,0)');
    side.addColorStop(0.78, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,.6)');
    g.fillStyle = side; g.fillRect(0, 0, W, FLOOR_TOP);

    /* --- колонны --- */
    function drawColumn(cx) {
      g.save();
      const cg = g.createLinearGradient(cx - 26, 0, cx + 26, 0);
      cg.addColorStop(0, '#070d10'); cg.addColorStop(0.22, '#223138'); cg.addColorStop(0.5, '#162126');
      cg.addColorStop(0.76, '#2b3c44'); cg.addColorStop(1, '#080f12');
      g.fillStyle = cg; g.fillRect(cx - 26, 0, 52, 322);
      g.strokeStyle = 'rgba(0,0,0,.32)'; g.lineWidth = 2;
      for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(cx + i * 9, 0); g.lineTo(cx + i * 9, 312); g.stroke(); }
      // база и капитель
      const bg2 = g.createLinearGradient(cx - 40, 0, cx + 40, 0);
      bg2.addColorStop(0, '#070c0e'); bg2.addColorStop(0.3, '#2b3a41'); bg2.addColorStop(0.65, '#19252a'); bg2.addColorStop(1, '#060b0d');
      g.fillStyle = bg2;
      g.fillRect(cx - 38, 308, 76, 10); g.fillRect(cx - 44, 318, 88, 15);
      g.fillRect(cx - 36, 14, 72, 9); g.fillRect(cx - 42, 0, 84, 15);
      g.strokeStyle = 'rgba(150,190,195,.1)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(cx - 38, 309); g.lineTo(cx + 38, 309); g.moveTo(cx - 44, 319); g.lineTo(cx + 44, 319); g.stroke();
      g.restore();
    }
    [78, 500, 1088, 1522].forEach(drawColumn);

    /* --- знамёна --- */
    function drawBanner(x, y, w, h, type) {
      g.save();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h);
      g.lineTo(x + w * 0.5, y + h - 18); g.lineTo(x, y + h); g.closePath();
      const bgr = g.createLinearGradient(x, y, x + w, y + h);
      bgr.addColorStop(0, '#2b1d16'); bgr.addColorStop(0.5, '#3d2a1e'); bgr.addColorStop(1, '#1c120d');
      g.fillStyle = bgr; g.fill();
      g.strokeStyle = 'rgba(190,130,80,.35)'; g.lineWidth = 1.5; g.stroke();
      g.strokeStyle = 'rgba(210,160,100,.42)'; g.lineWidth = 2.2;
      const cx = x + w / 2, cy = y + h * 0.42;
      if (type === 'star') {
        g.beginPath();
        for (let i = 0; i < 5; i++) {
          const a1 = -Math.PI / 2 + i * TAU / 5, a2 = a1 + TAU / 10;
          g.lineTo(cx + Math.cos(a1) * 25, cy + Math.sin(a1) * 25);
          g.lineTo(cx + Math.cos(a2) * 10.5, cy + Math.sin(a2) * 10.5);
        }
        g.closePath(); g.stroke();
        g.beginPath(); g.arc(cx, cy, 18, 0, TAU); g.strokeStyle = 'rgba(210,160,100,.2)'; g.stroke();
      } else {
        g.beginPath(); g.ellipse(cx, cy, 23, 12, 0, 0, TAU); g.stroke();
        g.beginPath(); g.arc(cx, cy, 6, 0, TAU); g.fillStyle = 'rgba(210,160,100,.32)'; g.fill();
        g.beginPath(); g.moveTo(cx, y + 10); g.lineTo(cx, y + h - 30); g.strokeStyle = 'rgba(210,160,100,.22)'; g.stroke();
      }
      // складки
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + w * 0.33, y, 3, h - 14); g.fillRect(x + w * 0.68, y, 2, h - 14);
      g.restore();
    }
    drawBanner(560, 74, 62, 144, 'star');
    drawBanner(1000, 86, 54, 122, 'eye');

    /* --- дверь слева --- */
    (function drawDoor() {
      const cx = 310;
      g.save();
      gothicPath(g, cx, 122, 330, 190, 88); g.fillStyle = '#162125'; g.fill();
      g.strokeStyle = '#33474e'; g.lineWidth = 3; g.stroke();
      gothicPath(g, cx, 106, 330, 198, 104); g.fillStyle = '#070c0f'; g.fill();
      // створка
      gothicPath(g, cx, 94, 330, 204, 120);
      const dg = g.createLinearGradient(cx - 94, 0, cx + 94, 0);
      dg.addColorStop(0, '#1d130d'); dg.addColorStop(0.25, '#3c2a1d'); dg.addColorStop(0.5, '#2b1d14'); dg.addColorStop(0.8, '#362519'); dg.addColorStop(1, '#150d09');
      g.fillStyle = dg; g.fill();
      g.save(); g.clip();
      g.strokeStyle = 'rgba(8,5,3,.65)'; g.lineWidth = 2.2;
      for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(cx + i * 25, 110); g.lineTo(cx + i * 25, 332); g.stroke(); }
      // железные полосы
      const bands = [222, 282];
      bands.forEach(function (by) {
        const bg3 = g.createLinearGradient(0, by - 6, 0, by + 6);
        bg3.addColorStop(0, 'rgba(70,84,86,.55)'); bg3.addColorStop(0.5, 'rgba(34,44,46,.9)'); bg3.addColorStop(1, 'rgba(12,17,18,.95)');
        g.fillStyle = bg3; g.fillRect(cx - 100, by - 6, 200, 12);
        g.fillStyle = 'rgba(170,190,190,.32)';
        for (let x = cx - 82; x <= cx + 82; x += 27) { g.beginPath(); g.arc(x, by, 2.1, 0, TAU); g.fill(); }
      });
      // ручка-кольцо
      g.strokeStyle = '#586563'; g.lineWidth = 4; g.beginPath(); g.arc(cx + 34, 256, 12, 0, TAU); g.stroke();
      g.fillStyle = '#3a4645'; g.beginPath(); g.arc(cx + 34, 244, 5, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(200,220,215,.25)'; g.lineWidth = 1.4; g.beginPath(); g.arc(cx + 34, 256, 12, Math.PI * 1.05, Math.PI * 1.6); g.stroke();
      // резной знак
      g.strokeStyle = 'rgba(205,165,110,.3)'; g.lineWidth = 2;
      g.beginPath(); g.arc(cx, 186, 24, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(cx, 160); g.lineTo(cx, 212); g.moveTo(cx - 22, 198); g.lineTo(cx + 22, 174); g.stroke();
      g.beginPath(); g.arc(cx, 186, 10, 0, TAU); g.stroke();
      // холодный отблеск сверху
      g.fillStyle = 'rgba(120,180,190,.06)'; g.fillRect(cx - 100, 100, 200, 60);
      g.restore();
      gothicPath(g, cx, 94, 330, 204, 120); g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 5; g.stroke();
      // порог
      g.fillStyle = '#1c292e'; g.fillRect(cx - 122, 322, 244, 11);
      g.fillStyle = 'rgba(160,200,205,.1)'; g.fillRect(cx - 122, 322, 244, 2);
      g.restore();
    })();

    /* --- витраж --- */
    (function drawWindow() {
      const cx = 800;
      // ореол
      let halo = g.createRadialGradient(cx, 190, 20, cx, 190, 360);
      halo.addColorStop(0, 'rgba(150,225,228,.42)'); halo.addColorStop(0.35, 'rgba(80,160,172,.24)');
      halo.addColorStop(0.72, 'rgba(40,95,110,.08)'); halo.addColorStop(1, 'rgba(20,50,60,0)');
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = halo; g.fillRect(cx - 380, 0, 760, 560); g.restore();

      // наружная каменная рама
      gothicPath(g, cx, 122, 332, 112, 18); g.fillStyle = '#142126'; g.fill();
      g.strokeStyle = '#3a545c'; g.lineWidth = 4; g.stroke();
      gothicPath(g, cx, 110, 328, 118, 30); g.fillStyle = '#0a1519'; g.fill();
      g.strokeStyle = 'rgba(130,190,196,.2)'; g.lineWidth = 2; g.stroke();

      // стекло
      g.save();
      gothicPath(g, cx, 100, 324, 126, 38); g.clip();
      const glass = g.createLinearGradient(0, 36, 0, 326);
      glass.addColorStop(0, '#2a5668'); glass.addColorStop(0.42, '#3f8591'); glass.addColorStop(0.8, '#2b6177'); glass.addColorStop(1, '#183246');
      g.fillStyle = glass; g.fillRect(680, 20, 240, 320);

      // цветные стёкла
      const paneCols = ['rgba(88,176,189,.42)', 'rgba(54,92,150,.45)', 'rgba(182,231,226,.4)', 'rgba(40,88,116,.4)', 'rgba(96,166,176,.32)', 'rgba(61,116,138,.45)'];
      const rowsY = [126, 164, 202, 238, 270, 298, 326];
      const colsX = [700, 752, 802, 852, 900];
      for (let r = 0; r < rowsY.length - 1; r++) {
        for (let c = 0; c < colsX.length - 1; c++) {
          g.fillStyle = paneCols[Math.floor(rnd() * paneCols.length)];
          g.fillRect(colsX[c], rowsY[r], colsX[c + 1] - colsX[c], rowsY[r + 1] - rowsY[r]);
          if (rnd() < 0.55) {
            g.fillStyle = 'rgba(190,235,235,.1)';
            g.beginPath();
            g.moveTo((colsX[c] + colsX[c + 1]) / 2, rowsY[r] + 3); g.lineTo(colsX[c + 1] - 3, (rowsY[r] + rowsY[r + 1]) / 2);
            g.lineTo((colsX[c] + colsX[c + 1]) / 2, rowsY[r + 1] - 3); g.lineTo(colsX[c] + 3, (rowsY[r] + rowsY[r + 1]) / 2);
            g.closePath(); g.fill();
          }
        }
      }
      // светящееся ядро
      let core = g.createRadialGradient(cx, 196, 10, cx, 196, 150);
      core.addColorStop(0, 'rgba(190,242,238,.32)'); core.addColorStop(0.5, 'rgba(110,200,205,.12)'); core.addColorStop(1, 'rgba(60,120,130,0)');
      g.fillStyle = core; g.fillRect(690, 20, 220, 310);

      // свинцовые переплёты
      g.strokeStyle = '#0c1e25'; g.lineWidth = 4.5;
      for (let i = 1; i < colsX.length - 1; i++) { g.beginPath(); g.moveTo(colsX[i], 164); g.lineTo(colsX[i], 326); g.stroke(); }
      rowsY.forEach(function (y) { g.beginPath(); g.moveTo(694, y); g.lineTo(906, y); g.stroke(); });

      // роза вверху
      g.fillStyle = 'rgba(14,34,41,.88)'; g.beginPath(); g.arc(cx, 128, 57, 0, TAU); g.fill();
      g.strokeStyle = '#162f38'; g.lineWidth = 5; g.beginPath(); g.arc(cx, 128, 57, 0, TAU); g.stroke();
      const rings = [[45, 'rgba(92,172,184,.7)'], [32, 'rgba(62,106,156,.75)'], [18, 'rgba(190,235,230,.72)'], [7, 'rgba(240,250,244,.85)']];
      rings.forEach(function (rg) {
        g.fillStyle = rg[1]; g.beginPath(); g.arc(cx, 128, rg[0], 0, TAU); g.fill();
        g.strokeStyle = '#0f252d'; g.lineWidth = 4; g.beginPath(); g.arc(cx, 128, rg[0], 0, TAU); g.stroke();
      });
      g.strokeStyle = '#0f252d'; g.lineWidth = 4;
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8 + 0.2;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * 20, 128 + Math.sin(a) * 20); g.lineTo(cx + Math.cos(a) * 54, 128 + Math.sin(a) * 54); g.stroke();
        g.fillStyle = 'rgba(182,231,226,.5)'; g.beginPath(); g.arc(cx + Math.cos(a + 0.39) * 38, 128 + Math.sin(a + 0.39) * 38, 4.5, 0, TAU); g.fill();
      }
      // нижние медальоны
      [[775, 286, 21], [829, 286, 21]].forEach(function (c) {
        g.fillStyle = 'rgba(18,42,52,.75)'; g.beginPath(); g.arc(c[0], c[1], c[2], 0, TAU); g.fill();
        g.strokeStyle = '#0e242c'; g.lineWidth = 4; g.beginPath(); g.arc(c[0], c[1], c[2], 0, TAU); g.stroke();
        g.strokeStyle = 'rgba(170,225,225,.55)'; g.lineWidth = 2.5; g.beginPath(); g.arc(c[0], c[1], c[2] - 6, 0, TAU); g.stroke();
      });
      g.strokeStyle = 'rgba(160,220,225,.35)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(706, 200); g.lineTo(744, 108); g.stroke();
      g.beginPath(); g.moveTo(722, 205); g.lineTo(758, 122); g.stroke();

      // диагональный блик
      const shine = g.createLinearGradient(700, 40, 900, 320);
      shine.addColorStop(0, 'rgba(255,255,255,0)'); shine.addColorStop(0.42, 'rgba(235,255,250,.14)');
      shine.addColorStop(0.5, 'rgba(255,255,255,0)'); shine.addColorStop(1, 'rgba(0,0,0,.25)');
      g.fillStyle = shine; g.fillRect(690, 20, 220, 320);
      g.restore(); // clip

      // переплёт по контуру
      gothicPath(g, cx, 100, 324, 126, 38); g.strokeStyle = '#223f47'; g.lineWidth = 7; g.stroke();
      gothicPath(g, cx, 100, 324, 126, 38); g.strokeStyle = 'rgba(160,225,228,.25)'; g.lineWidth = 2; g.stroke();
      // подоконник
      const sill = g.createLinearGradient(0, 320, 0, 336);
      sill.addColorStop(0, '#2e434b'); sill.addColorStop(1, '#101b1f');
      g.fillStyle = sill; g.fillRect(674, 320, 252, 14);
      g.fillStyle = 'rgba(175,228,230,.2)'; g.fillRect(674, 320, 252, 2);
    })();

    /* --- заложенная арка справа --- */
    (function drawBlockedArch() {
      const cx = 1345;
      gothicPath(g, cx, 120, 330, 196, 92); g.fillStyle = '#1b282d'; g.fill();
      g.strokeStyle = '#33474e'; g.lineWidth = 3; g.stroke();
      gothicPath(g, cx, 100, 330, 204, 112); g.fillStyle = '#080e11'; g.fill();
      g.save(); gothicPath(g, cx, 94, 328, 208, 122); g.clip();
      g.fillStyle = '#0f171a'; g.fillRect(cx - 100, 100, 200, 240);
      for (let row = 0, y = 128; y < 336; y += 24, row++) {
        for (let x = cx - 100 + (row % 2 ? 18 : -4); x < cx + 100; x += 46) {
          const w = 42 + rnd() * 6, shade = Math.floor(16 + rnd() * 12);
          g.fillStyle = 'rgb(' + shade + ',' + (shade + 8) + ',' + (shade + 11) + ')';
          rr(g, x + 1.5, y + 1.5, w, 21, 2); g.fill();
          g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.5; g.stroke();
          g.fillStyle = 'rgba(130,175,180,.05)'; g.fillRect(x + 3, y + 2, w - 3, 2);
        }
      }
      // рунический знак
      g.strokeStyle = 'rgba(140,175,175,.24)'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(cx, 232, 32, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(cx, 194); g.lineTo(cx, 278); g.stroke();
      g.beginPath(); g.moveTo(cx, 236); g.lineTo(cx - 25, 264); g.moveTo(cx, 236); g.lineTo(cx + 25, 264); g.stroke();
      g.beginPath(); g.arc(cx, 248, 8, 0, TAU); g.stroke();
      const sh = g.createLinearGradient(0, 100, 0, 330); sh.addColorStop(0, 'rgba(0,0,0,.55)'); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.4)');
      g.fillStyle = sh; g.fillRect(cx - 100, 100, 200, 240);
      g.restore();
      gothicPath(g, cx, 94, 328, 208, 122); g.strokeStyle = '#070c0e'; g.lineWidth = 5; g.stroke();
      g.fillStyle = '#1c292e'; g.fillRect(cx - 120, 324, 240, 9);
    })();

    /* --- настенные шандалы (погасшие) --- */
    [[642, 206], [958, 206]].forEach(function (p) {
      g.save(); g.translate(p[0], p[1]);
      g.strokeStyle = '#2e3a3c'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-24, 6); g.quadraticCurveTo(0, 34, 24, 6); g.stroke();
      g.fillStyle = '#3a342b'; g.fillRect(-6, -22, 12, 32);
      g.strokeStyle = '#1e211f'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -22); g.lineTo(0, -28); g.stroke();
      g.fillStyle = '#55503f'; g.beginPath(); g.ellipse(0, 10, 16, 5, 0, 0, TAU); g.fill();
      g.restore();
    });

    /* --- линия пола и пол --- */
    const floorGrad = g.createLinearGradient(0, FLOOR_TOP, 0, H);
    floorGrad.addColorStop(0, '#162327'); floorGrad.addColorStop(0.22, '#111b1e'); floorGrad.addColorStop(0.65, '#0b1315'); floorGrad.addColorStop(1, '#060b0c');
    g.fillStyle = floorGrad; g.fillRect(0, FLOOR_TOP, W, H - FLOOR_TOP);

    // перспективная плитка
    const yLines = [330, 344, 361, 383, 411, 446, 490, 545, 612, 694, 792, 910];
    const vpx = 800, vpy = 188;
    const fx = function (xb, y) { return vpx + (xb - vpx) * ((y - vpy) / (910 - vpy)); };
    g.save(); g.beginPath(); g.rect(0, FLOOR_TOP, W, H - FLOOR_TOP); g.clip();
    for (let bi = 0; bi < yLines.length - 1; bi++) {
      const ya = yLines[bi], yb = yLines[bi + 1];
      for (let k = -11; k <= 10; k++) {
        const xa1 = fx(800 + k * 126, ya), xa2 = fx(800 + (k + 1) * 126, ya);
        const xb1 = fx(800 + k * 126, yb), xb2 = fx(800 + (k + 1) * 126, yb);
        if (Math.max(xa2, xb2) < -40 || Math.min(xa1, xb1) > W + 40) continue;
        g.beginPath(); g.moveTo(xa1, ya); g.lineTo(xa2, ya); g.lineTo(xb2, yb); g.lineTo(xb1, yb); g.closePath();
        if ((bi + k) & 1) { g.fillStyle = 'rgba(160,195,195,.028)'; g.fill(); }
        else { g.fillStyle = 'rgba(0,0,0,.09)'; g.fill(); }
        g.strokeStyle = 'rgba(150,185,185,.055)'; g.lineWidth = 1.2; g.stroke();
      }
    }
    // трещины
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1.5;
    for (let i = 0; i < 16; i++) {
      let x = 120 + rnd() * 1360, y = 420 + rnd() * 420; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 4; s++) { x += (rnd() - 0.5) * 70; y += (rnd() - 0.3) * 34; g.lineTo(x, y); }
      g.stroke();
    }
    g.restore();

    // затемнение у стены и по краям пола
    let topShade = g.createLinearGradient(0, FLOOR_TOP, 0, 560);
    topShade.addColorStop(0, 'rgba(2,6,8,.85)'); topShade.addColorStop(0.25, 'rgba(3,8,10,.35)'); topShade.addColorStop(1, 'rgba(3,8,10,0)');
    g.fillStyle = topShade; g.fillRect(0, FLOOR_TOP, W, 240);
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(0, FLOOR_TOP - 4, W, 6);
    g.fillStyle = 'rgba(150,190,195,.08)'; g.fillRect(0, FLOOR_TOP - 5, W, 1.5);
    let botShade = g.createLinearGradient(0, 720, 0, 900);
    botShade.addColorStop(0, 'rgba(1,4,5,0)'); botShade.addColorStop(1, 'rgba(1,3,4,.6)');
    g.fillStyle = botShade; g.fillRect(0, 720, W, 180);

    /* --- холодный свет из окна --- */
    g.save(); g.globalCompositeOperation = 'lighter';
    let beam = g.createLinearGradient(0, 150, 0, 900);
    beam.addColorStop(0, 'rgba(160,232,236,.2)'); beam.addColorStop(0.35, 'rgba(112,196,205,.11)'); beam.addColorStop(1, 'rgba(70,140,152,.015)');
    g.fillStyle = beam;
    g.beginPath(); g.moveTo(704, 118); g.lineTo(896, 118); g.lineTo(1086, 900); g.lineTo(452, 900); g.closePath(); g.fill();
    let pool = g.createRadialGradient(790, 640, 20, 790, 640, 440);
    pool.addColorStop(0, 'rgba(100,175,185,.16)'); pool.addColorStop(0.55, 'rgba(60,120,135,.08)'); pool.addColorStop(1, 'rgba(30,70,85,0)');
    g.save(); g.translate(790, 610); g.scale(1, 0.52); g.translate(0, -610); g.fillStyle = pool; g.beginPath(); g.arc(790, 610, 440, 0, TAU); g.fill(); g.restore();
    // холодный отблеск на полу у окна
    let lp = g.createRadialGradient(800, 420, 10, 800, 420, 300);
    lp.addColorStop(0, 'rgba(120,195,205,.18)'); lp.addColorStop(0.5, 'rgba(70,130,145,.07)'); lp.addColorStop(1, 'rgba(40,80,95,0)');
    g.save(); g.translate(800, 440); g.scale(1, 0.42); g.translate(0, -440); g.fillStyle = lp; g.beginPath(); g.arc(800, 440, 300, 0, TAU); g.fill(); g.restore();
    g.restore();

    /* --- меловой круг --- */
    (function drawChalkCircle() {
      const cx = 612, cy = 738, rx = 176, ry = 72;
      g.save();
      // лёгкое светлое пятно на полу
      let cp = g.createRadialGradient(cx, cy, 10, cx, cy, rx * 1.08);
      cp.addColorStop(0, 'rgba(210,210,190,.06)'); cp.addColorStop(0.75, 'rgba(190,195,175,.045)'); cp.addColorStop(1, 'rgba(190,195,175,0)');
      g.save(); g.translate(cx, cy); g.scale(1, ry / rx); g.translate(-cx, -cy);
      g.fillStyle = cp; g.beginPath(); g.arc(cx, cy, rx * 1.08, 0, TAU); g.fill(); g.restore();

      g.lineCap = 'round';
      function ellipsePath(mul, dash) {
        g.beginPath(); g.ellipse(cx, cy, rx * mul, ry * mul, 0, 0, TAU);
        if (dash) g.setLineDash(dash); else g.setLineDash([]);
      }
      // основные кольца
      g.strokeStyle = 'rgba(214,218,200,.42)'; g.lineWidth = 3.2; ellipsePath(1.0); g.stroke();
      g.strokeStyle = 'rgba(214,218,200,.3)'; g.lineWidth = 2; ellipsePath(0.93); g.stroke();
      g.strokeStyle = 'rgba(214,218,200,.28)'; g.lineWidth = 2.2; ellipsePath(0.74, [12, 9]); g.stroke();
      g.strokeStyle = 'rgba(214,218,200,.18)'; g.lineWidth = 1.6; ellipsePath(0.5, [4, 10]); g.stroke();
      g.setLineDash([]);
      // насечки и руны
      for (let i = 0; i < 36; i++) {
        const a = i * TAU / 36 + 0.04;
        const ca = Math.cos(a), sa = Math.sin(a);
        const r1 = 0.95, r2 = 1.0;
        if (i % 3 === 0) {
          g.strokeStyle = 'rgba(224,222,200,.5)'; g.lineWidth = 2.2;
          g.beginPath(); g.moveTo(cx + ca * rx * r1, cy + sa * ry * r1); g.lineTo(cx + ca * rx * r2, cy + sa * ry * r2); g.stroke();
        } else {
          g.fillStyle = 'rgba(224,222,200,.36)';
          g.beginPath(); g.arc(cx + ca * rx * 0.985, cy + sa * ry * 0.985, 1.7, 0, TAU); g.fill();
        }
        if (i % 4 === 1) {
          g.strokeStyle = 'rgba(224,222,200,.34)'; g.lineWidth = 1.8;
          const rx0 = 0.84, ry0 = 0.84, ang = a + 0.02;
          const px = cx + Math.cos(ang) * rx * rx0, py = cy + Math.sin(ang) * ry * rx0;
          g.beginPath(); g.moveTo(px - 5, py - 3); g.lineTo(px + 4, py + 3); g.moveTo(px + 2, py - 5); g.lineTo(px - 2, py + 5); g.stroke();
        }
      }
      // стрелки и ромбы по сторонам
      [[0, 1.06], [Math.PI, 1.06], [-Math.PI / 2, 1.1], [Math.PI / 2, 1.1]].forEach(function (p) {
        const a = p[0], m = p[1];
        const px = cx + Math.cos(a) * rx * m, py = cy + Math.sin(a) * ry * m;
        g.save(); g.translate(px, py); g.rotate(a + Math.PI / 2);
        g.strokeStyle = 'rgba(224,222,200,.5)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(0, -8); g.lineTo(7, 0); g.lineTo(0, 8); g.lineTo(-7, 0); g.closePath(); g.stroke();
        g.restore();
      });
      // полумесяцы внутри
      g.strokeStyle = 'rgba(224,222,200,.38)'; g.lineWidth = 2.4;
      [[-0.86, 0.12], [0.86, -0.1]].forEach(function (q) {
        g.beginPath(); g.ellipse(cx + q[0] * rx, cy + q[1] * ry, 20, 9, q[0] < 0 ? 0.5 : -0.5, 0.4, Math.PI * 1.65); g.stroke();
      });
      // пыль/крошка мела
      for (let i = 0; i < 70; i++) {
        const a = rnd() * TAU, m = 0.55 + rnd() * 0.52;
        const px = cx + Math.cos(a) * rx * m + (rnd() - 0.5) * 12, py = cy + Math.sin(a) * ry * m + (rnd() - 0.5) * 8;
        g.fillStyle = 'rgba(225,225,205,' + (0.05 + rnd() * 0.14) + ')';
        g.beginPath(); g.arc(px, py, 0.8 + rnd() * 1.6, 0, TAU); g.fill();
      }
      g.restore();
    })();

    /* --- бумаги на полу --- */
    function drawPaper(x, y, rot, w, h, lines) {
      g.save(); g.translate(x, y); g.rotate(rot);
      g.fillStyle = 'rgba(0,0,0,.35)'; rr(g, -w / 2 + 3, -h / 2 + 4, w, h, 2); g.fill();
      const pg = g.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      pg.addColorStop(0, 'rgba(198,184,150,.78)'); pg.addColorStop(0.5, 'rgba(160,145,112,.72)'); pg.addColorStop(1, 'rgba(108,96,72,.78)');
      g.fillStyle = pg; rr(g, -w / 2, -h / 2, w, h, 2); g.fill();
      g.strokeStyle = 'rgba(52,42,28,.38)'; g.lineWidth = 1.2;
      for (let i = 0; i < lines; i++) {
        g.beginPath(); g.moveTo(-w * 0.34, -h * 0.3 + i * h * 0.19); g.lineTo(w * (0.12 + rnd() * 0.24), -h * 0.3 + i * h * 0.19); g.stroke();
      }
      g.restore();
    }
    drawPaper(756, 812, -0.38, 62, 44, 3);
    drawPaper(792, 836, 0.24, 52, 38, 2);
    drawPaper(716, 822, 0.72, 46, 34, 2);
    drawPaper(958, 760, 0.18, 50, 36, 3);
    drawPaper(444, 840, -0.24, 48, 34, 2);

    /* --- скамьи на переднем плане --- */
    function drawPew(x, y, w, h, mirror) {
      g.save(); g.translate(x, y); if (mirror) { g.translate(w, 0); g.scale(-1, 1); }
      g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.ellipse(w * 0.5, h + 10, w * 0.56, 22, 0, 0, TAU); g.fill();
      // спинка
      const wg = g.createLinearGradient(0, 0, 0, h);
      wg.addColorStop(0, '#42301f'); wg.addColorStop(0.16, '#2a1d14'); wg.addColorStop(0.72, '#1a110c'); wg.addColorStop(1, '#0b0705');
      const wood = g.createLinearGradient(0, 0, 0, h);
      wood.addColorStop(0, '#3d2c1e'); wood.addColorStop(0.35, '#2a1d15'); wood.addColorStop(1, '#140d09');
      g.fillStyle = wood; rr(g, 6, 26, w - 8, h - 26, 4); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 2; g.stroke();
      // верхняя перекладина
      g.fillStyle = '#3a2a1c'; rr(g, 0, 12, w, 20, 5); g.fill();
      g.fillStyle = 'rgba(255,200,130,.12)'; rr(g, 4, 13, w - 8, 4, 2); g.fill();
      g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(4, 30, w - 8, 5);
      // филёнки
      const pw = (w - 46) / 2;
      for (let i = 0; i < 2; i++) {
        const px = 22 + i * (pw + 4), py = 46, ph = h - 70;
        g.fillStyle = 'rgba(0,0,0,.28)'; rr(g, px, py, pw, ph, 3); g.fill();
        g.strokeStyle = 'rgba(120,85,55,.35)'; g.lineWidth = 2; g.stroke();
        g.beginPath(); g.moveTo(px + pw * 0.2, py + ph - 12); g.quadraticCurveTo(px + pw * 0.5, py + 8, px + pw * 0.8, py + ph - 12); g.strokeStyle = 'rgba(120,85,55,.3)'; g.stroke();
      }
      g.strokeStyle = 'rgba(0,0,0,.42)'; g.lineWidth = 1.6;
      for (let i = 1; i < 5; i++) { const lx = 16 + i * (w - 20) / 5; g.beginPath(); g.moveTo(lx, 34); g.lineTo(lx, h - 8); g.stroke(); }
      // столбик с навершием
      g.fillStyle = '#2c1f15'; rr(g, w - 24, -14, 24, h + 8, 4); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#3b2a1c'; g.beginPath(); g.arc(w - 12, -14, 15, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.stroke();
      g.fillStyle = 'rgba(255,200,130,.13)'; g.beginPath(); g.arc(w - 16, -19, 5, 0, TAU); g.fill();
      // блик на переднем крае
      g.fillStyle = 'rgba(255,190,120,.06)'; g.fillRect(10, 14, w - 30, 2);
      g.restore();
    }
    drawPew(-16, 696, 170, 138, false);
    drawPew(1448, 690, 176, 150, true);

    /* --- канделябр у правой стены (декоративный, погасший) --- */
    (function drawCandelabra() {
      const bx = 1242, by = 640;
      g.save();
      g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.ellipse(bx, by + 4, 54, 15, 0, 0, TAU); g.fill();
      const iron = '#161310', ironHi = 'rgba(180,150,110,.22)';
      g.strokeStyle = iron; g.lineCap = 'round'; g.lineJoin = 'round';
      // ножки
      g.lineWidth = 7;
      g.beginPath(); g.moveTo(bx, by - 6); g.bezierCurveTo(bx - 10, by - 22, bx - 24, by - 2, bx - 44, by + 2); g.stroke();
      g.beginPath(); g.moveTo(bx, by - 6); g.bezierCurveTo(bx + 10, by - 22, bx + 24, by - 2, bx + 44, by + 2); g.stroke();
      g.beginPath(); g.moveTo(bx - 3, by - 6); g.quadraticCurveTo(bx - 4, by - 30, bx - 14, by - 44); g.stroke();
      g.beginPath(); g.moveTo(bx + 3, by - 6); g.quadraticCurveTo(bx + 4, by - 30, bx + 14, by - 44); g.stroke();
      // стойка
      g.lineWidth = 8; g.beginPath(); g.moveTo(bx, by - 8); g.lineTo(bx, by - 92); g.stroke();
      g.strokeStyle = ironHi; g.lineWidth = 2; g.beginPath(); g.moveTo(bx - 2, by - 14); g.lineTo(bx - 2, by - 88); g.stroke();
      g.strokeStyle = iron;
      // узел и рога
      g.fillStyle = iron; g.beginPath(); g.ellipse(bx, by - 46, 11, 7, 0, 0, TAU); g.fill();
      g.lineWidth = 6;
      g.beginPath(); g.moveTo(bx, by - 86); g.bezierCurveTo(bx - 22, by - 110, bx - 58, by - 104, bx - 60, by - 86); g.stroke();
      g.beginPath(); g.moveTo(bx, by - 86); g.bezierCurveTo(bx + 22, by - 110, bx + 58, by - 104, bx + 60, by - 86); g.stroke();
      g.beginPath(); g.moveTo(bx, by - 94); g.lineTo(bx, by - 112); g.stroke();
      // чашечки и свечи
      [[-60, -86], [60, -86], [0, -112]].forEach(function (c) {
        const px = bx + c[0], py = by + c[1];
        g.fillStyle = '#241e17'; g.beginPath(); g.ellipse(px, py, 13, 5, 0, 0, TAU); g.fill();
        g.fillStyle = '#6a5e4a'; rr(g, px - 5, py - 22, 10, 23, 2); g.fill();
        g.fillStyle = 'rgba(230,220,190,.25)'; g.fillRect(px - 3, py - 21, 2, 19);
        g.strokeStyle = '#0a0907'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(px, py - 22); g.lineTo(px + 1, py - 29); g.stroke();
        g.strokeStyle = iron;
      });
      g.restore();
    })();

    /* --- виньетка и зерно --- */
    vignetteCanvas = document.createElement('canvas'); vignetteCanvas.width = W; vignetteCanvas.height = H;
    const vg = vignetteCanvas.getContext('2d');
    const vgr = vg.createRadialGradient(800, 440, 240, 800, 450, 920);
    vgr.addColorStop(0, 'rgba(0,0,0,0)'); vgr.addColorStop(0.58, 'rgba(1,5,7,.14)');
    vgr.addColorStop(0.84, 'rgba(1,5,7,.46)'); vgr.addColorStop(1, 'rgba(0,3,5,.82)');
    vg.fillStyle = vgr; vg.fillRect(0, 0, W, H);

    grainCanvas = document.createElement('canvas'); grainCanvas.width = 256; grainCanvas.height = 256;
    const gg = grainCanvas.getContext('2d');
    const idt = gg.createImageData(256, 256);
    for (let i = 0; i < idt.data.length; i += 4) {
      const v = 110 + Math.floor(rnd() * 145);
      idt.data[i] = v; idt.data[i + 1] = v; idt.data[i + 2] = v; idt.data[i + 3] = Math.floor(rnd() * 80);
    }
    gg.putImageData(idt, 0, 0);

    // пылинки в луче
    for (let i = 0; i < 46; i++) {
      dust.push({ x: 560 + rnd() * 480, y: 360 + rnd() * 480, phase: rnd() * TAU, sp: 0.25 + rnd() * 0.6, size: 1 + rnd() * 2.2, a: 0.12 + rnd() * 0.3 });
    }
  }

  /* =====================================================================
     ДИНАМИЧЕСКАЯ ОТРИСОВКА
     ===================================================================== */
  function candleH(h) { return h.kind === 'circle' ? 48 : h.kind === 'exit' ? 44 : 40; }
  function flamePos(h) {
    return { x: h.x, y: h.y - 6 - candleH(h) - 17 };
  }

  function drawHolder(g, h, t) {
    const lit = h.lit;
    const ch = candleH(h);
    const top = h.y - 6 - ch;
    g.save();
    // тень
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.beginPath(); g.ellipse(h.x + 3, h.y + 5, 34, 11, 0, 0, TAU); g.fill();
    // блюдо-подсвечник
    const bg = g.createLinearGradient(h.x - 32, h.y - 8, h.x + 32, h.y + 10);
    if (lit) { bg.addColorStop(0, '#7a5e36'); bg.addColorStop(0.5, '#c59d59'); bg.addColorStop(1, '#6d522e'); }
    else { bg.addColorStop(0, '#34332c'); bg.addColorStop(0.5, '#5b5648'); bg.addColorStop(1, '#272620'); }
    g.fillStyle = bg; g.beginPath(); g.ellipse(h.x, h.y, 32, 10, 0, 0, TAU); g.fill();
    g.strokeStyle = lit ? 'rgba(255,210,140,.55)' : 'rgba(185,180,155,.2)'; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = lit ? '#e2bc78' : '#6f6857';
    g.beginPath(); g.ellipse(h.x, h.y - 4, 23, 7, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.beginPath(); g.ellipse(h.x, h.y - 4.5, 15, 4, 0, 0, TAU); g.fill();
    // копоть после гашения
    if (h.snuffFx > 0.01) {
      g.fillStyle = 'rgba(8,7,6,' + (h.snuffFx * 0.55) + ')';
      g.beginPath(); g.ellipse(h.x + 1, h.y - 5, 26 + h.snuffFx * 8, 7.5, 0, 0, TAU); g.fill();
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.ellipse(h.x - 20 + i * 13, h.y + 1 + (i % 2), 5, 2.2, 0, 0, TAU); g.fill();
      }
    }
    // тёмный воск на подставке (после гашения)
    // стакан держателя
    g.strokeStyle = 'rgba(12,11,9,.85)'; g.lineWidth = 2.4;
    g.beginPath(); g.ellipse(h.x, h.y - 5, 12, 4.6, 0, 0, TAU); g.stroke();

    if (h.hasCandle) {
      const cw = 10.5;
      // тело свечи
      const cg = g.createLinearGradient(h.x - cw, 0, h.x + cw, 0);
      if (lit) { cg.addColorStop(0, '#b69664'); cg.addColorStop(0.32, '#f7e8c4'); cg.addColorStop(0.55, '#fff8e7'); cg.addColorStop(0.82, '#dcc190'); cg.addColorStop(1, '#9c7f54'); }
      else { cg.addColorStop(0, '#7c725f'); cg.addColorStop(0.35, '#c4b696'); cg.addColorStop(0.6, '#d8ccb0'); cg.addColorStop(0.85, '#9e9176'); cg.addColorStop(1, '#6b6252'); }
      g.fillStyle = cg;
      g.beginPath();
      g.moveTo(h.x - cw, h.y - 5);
      g.lineTo(h.x - cw + 0.5, top + 4);
      g.quadraticCurveTo(h.x - cw + 0.5, top - 2, h.x - 4, top + 1);
      g.quadraticCurveTo(h.x, top + 3.5, h.x + 4, top + 0.5);
      g.quadraticCurveTo(h.x + cw - 0.5, top - 2.5, h.x + cw - 0.5, top + 4);
      g.lineTo(h.x + cw, h.y - 5);
      g.quadraticCurveTo(h.x, h.y + 1, h.x - cw, h.y - 5);
      g.closePath(); g.fill();
      // подтёки воска
      g.fillStyle = lit ? 'rgba(255,244,215,.85)' : 'rgba(210,198,172,.75)';
      g.beginPath(); g.ellipse(h.x - cw + 2, top + 12, 3.2, 9, 0.05, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(h.x + cw - 3, top + 20, 2.7, 8, -0.05, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(h.x + 2, top + 5, 6.5, 2.8, 0, 0, TAU); g.fill();
      g.fillStyle = lit ? 'rgba(255,240,200,.35)' : 'rgba(0,0,0,.22)';
      g.beginPath(); g.ellipse(h.x + 8, h.y - 8, 7, 2.5, 0, 0, TAU); g.fill();
      // фитиль
      g.strokeStyle = '#181410'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(h.x, top + 1); g.quadraticCurveTo(h.x + 1.5, top - 4, h.x + 0.5, top - 7); g.stroke();
      if (!lit) { g.fillStyle = 'rgba(35,30,24,.9)'; g.beginPath(); g.arc(h.x + 0.5, top - 7, 1.7, 0, TAU); g.fill(); }
    }
    g.restore();
  }

  function drawWarmLights(g, t) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      if (!h.lit) continue;
      const s = Math.min(1, h.litT * 2.6);
      const lp = flamePos(h);
      const fl = 0.92 + 0.06 * Math.sin(t * 8.3 + h.flameSeed) + 0.035 * Math.sin(t * 17.1 + h.flameSeed * 1.7);
      const rad = (CFG.lightRadius + 12) * fl;
      // большой тёплый круг на полу и стенах
      const gr = g.createRadialGradient(lp.x, lp.y + 20, 6, lp.x, lp.y + 20, rad);
      gr.addColorStop(0, 'rgba(255,222,158,' + (0.46 * s) + ')');
      gr.addColorStop(0.26, 'rgba(255,184,96,' + (0.27 * s) + ')');
      gr.addColorStop(0.58, 'rgba(255,136,54,' + (0.115 * s) + ')');
      gr.addColorStop(1, 'rgba(255,110,30,0)');
      g.fillStyle = gr;
      g.fillRect(lp.x - rad, lp.y + 20 - rad, rad * 2, rad * 2);
      // вытянутое пятно по полу
      g.save();
      g.translate(h.x, h.y - 2); g.scale(1, 0.36);
      const gp = g.createRadialGradient(0, 0, 8, 0, 0, rad * 1.02);
      gp.addColorStop(0, 'rgba(255,196,112,' + (0.3 * s) + ')');
      gp.addColorStop(0.45, 'rgba(255,146,64,' + (0.14 * s) + ')');
      gp.addColorStop(1, 'rgba(255,110,30,0)');
      g.fillStyle = gp; g.beginPath(); g.arc(0, 0, rad * 1.02, 0, TAU); g.fill();
      g.restore();
    }
    g.restore();
  }

  function drawFlame(g, h, t) {
    if (!h.lit) return;
    const top = h.y - 6 - candleH(h);
    const scale = Math.min(1, h.litT * 3.2 + 0.05);
    const sway = Math.sin(t * 9.2 + h.flameSeed) * 3.2 + Math.sin(t * 15.7 + h.flameSeed * 0.7) * 1.4;
    const fx = h.x + Math.sin(t * 7.1 + h.flameSeed) * 1.6;
    const fy = top - 15 + Math.cos(t * 8.7 + h.flameSeed) * 1.3;
    // ореол
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(fx, fy, 0, fx, fy, 74 * scale);
    halo.addColorStop(0, 'rgba(255,205,120,.62)'); halo.addColorStop(0.3, 'rgba(255,155,70,.3)');
    halo.addColorStop(0.65, 'rgba(255,110,40,.09)'); halo.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = halo; g.fillRect(fx - 80, fy - 80, 160, 160);
    g.restore();

    g.save();
    g.translate(fx, fy); g.scale(scale, scale);
    // внешнее пламя
    const tipY = -23 - Math.abs(Math.sin(t * 12.4 + h.flameSeed)) * 3;
    g.beginPath();
    g.moveTo(0, 20);
    g.bezierCurveTo(-13, 13, -11, 0, sway * 0.55, tipY);
    g.bezierCurveTo(11, -2, 13, 13, 0, 20);
    g.closePath();
    const fg = g.createLinearGradient(0, 22, 0, tipY);
    fg.addColorStop(0, 'rgba(255,120,25,.5)'); fg.addColorStop(0.3, '#ff8f26'); fg.addColorStop(0.62, '#ffd166'); fg.addColorStop(1, '#fff6d2');
    g.fillStyle = fg; g.shadowColor = 'rgba(255,160,60,.95)'; g.shadowBlur = 16; g.fill(); g.shadowBlur = 0;
    // внутреннее ядро
    g.beginPath();
    g.moveTo(0, 17);
    g.bezierCurveTo(-6.5, 11, -6, 1, sway * 0.22, -11);
    g.bezierCurveTo(6, 1, 6.5, 11, 0, 17);
    g.closePath(); g.fillStyle = 'rgba(255,250,224,.95)'; g.fill();
    g.beginPath(); g.ellipse(0, 15, 4.6, 3.6, 0, 0, TAU); g.fillStyle = 'rgba(120,175,255,.6)'; g.fill();
    g.restore();

    // тлеющий фитиль
    g.fillStyle = 'rgba(255,180,80,.95)'; g.beginPath(); g.arc(h.x, top - 4.5, 2.1, 0, TAU); g.fill();
  }

  function drawLightBeamDust(g, t) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      const x = d.x + Math.sin(t * d.sp * 0.6 + d.phase) * 42;
      const y = d.y + Math.sin(t * d.sp * 0.43 + d.phase * 1.7) * 20 - ((t * 4 * d.sp) % 26);
      const tw = 0.55 + 0.45 * Math.sin(t * (0.7 + d.sp) + d.phase * 2.3);
      const a = d.a * tw;
      g.fillStyle = 'rgba(184,230,232,' + a + ')';
      g.beginPath(); g.arc(x, y, d.size, 0, TAU); g.fill();
    }
    g.restore();
  }

  function drawClues(g, t) {
    for (let i = 0; i < clues.length; i++) {
      const c = clues[i];
      if (c.alpha <= 0.012) continue;
      const def = CLUE_DEFS[i];
      const a = smooth(Math.min(1, c.alpha / 0.92));
      const rise = (1 - smooth(c.alpha)) * 14;
      const pulse = c.pulse > 0 ? c.pulse : 0;
      g.save();
      g.globalAlpha = a;
      g.translate(def.x, def.y + rise);
      g.textAlign = def.align;
      g.textBaseline = 'alphabetic';
      // заголовок
      g.font = '600 18px "Bahnschrift Condensed", "Arial Narrow", Arial, sans-serif';
      if ('letterSpacing' in g) g.letterSpacing = '4px';
      g.fillStyle = '#e9c896';
      g.shadowColor = 'rgba(255,150,60,.75)'; g.shadowBlur = 10 + pulse * 16;
      g.fillText(def.title, 0, 0);
      // рукописные строки
      g.font = def.size + 'px "Ink Free", "Segoe Script", "Comic Sans MS", cursive';
      if ('letterSpacing' in g) g.letterSpacing = '0.5px';
      g.fillStyle = '#fff0d2';
      g.shadowColor = 'rgba(255,140,45,.85)';
      for (let l = 0; l < def.lines.length; l++) {
        const ly = def.size * 1.12 + l * def.size * 1.1;
        g.shadowBlur = 14 + pulse * 16 + 6;
        g.fillText(def.lines[l], 0, ly);
        g.shadowBlur = 2;
        g.fillStyle = '#fff6e2'; g.fillText(def.lines[l], 0, ly); g.fillStyle = '#fff0d2';
      }
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.restore();
    }
  }

  function drawParticles(g) {
    g.save();
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'smoke') {
        const r = p.size * (1.5 - a * 0.6);
        g.fillStyle = 'rgba(178,183,178,' + (a * 0.28) + ')';
        g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.fill();
        g.fillStyle = 'rgba(205,208,200,' + (a * 0.14) + ')';
        g.beginPath(); g.arc(p.x - r * 0.25, p.y - r * 0.25, r * 0.55, 0, TAU); g.fill();
      } else if (p.type === 'wax') {
        g.fillStyle = 'rgba(30,17,9,' + (a * 0.85) + ')';
        g.beginPath(); g.ellipse(p.x, p.y, p.size, p.size * 1.5, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(150,96,42,' + (a * 0.4) + ')';
        g.beginPath(); g.ellipse(p.x - p.size * 0.25, p.y - p.size * 0.3, p.size * 0.35, p.size * 0.55, 0, 0, TAU); g.fill();
      } else if (p.type === 'ember') {
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = 'rgba(255,160,70,' + (a * 0.85) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,225,160,' + (a * 0.7) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.size * 0.4, 0, TAU); g.fill();
        g.globalCompositeOperation = 'source-over';
      } else if (p.type === 'spark') {
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = 'rgba(255,228,160,' + (a * 0.9) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.size * (0.6 + a * 0.5), 0, TAU); g.fill();
        g.globalCompositeOperation = 'source-over';
      } else { // dust
        g.fillStyle = 'rgba(155,165,155,' + (a * 0.25) + ')';
        g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
      }
    }
    g.restore();
  }

  function drawActionAndBreath(g, t) {
    // кольцо прогресса над выбранным держателем
    if (player.action) {
      const h = holderById(player.action.holderId);
      if (h) {
        const pr = clamp(player.action.t / player.action.dur, 0, 1);
        const cx = h.x, cy = h.y - 108, r = 17;
        g.save();
        g.fillStyle = 'rgba(5,9,10,.72)'; g.beginPath(); g.arc(cx, cy, r + 4, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(240,220,185,.22)'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
        g.strokeStyle = player.action.type === 'light' ? '#ffbf62' : '#f3d9a4'; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * pr); g.stroke();
        g.shadowColor = 'rgba(255,170,70,.8)'; g.shadowBlur = 10;
        g.fillStyle = '#ffe3ad'; g.beginPath(); g.arc(cx, cy, 3.4, 0, TAU); g.fill();
        g.restore();
      }
    }
    // шкала дыхания
    const near = monsterActive() && dist(player.x, player.y, monster.x, monster.y) < CFG.breathDist + 42;
    const show = player.breath < 99.4 || player.holding || player.gasp > 0 || near;
    if (!show) return;
    const bw = 68, bh = 7;
    const bx = player.x - bw / 2, by = player.y - 158;
    g.save();
    g.fillStyle = 'rgba(4,8,9,.72)';
    rr(g, bx - 3, by - 3, bw + 6, bh + 6, 5); g.fill();
    g.strokeStyle = 'rgba(240,222,190,.35)'; g.lineWidth = 1.2; g.stroke();
    const frac = clamp(player.breath / 100, 0, 1);
    let col = '#e7d4b0';
    if (player.gasp > 0 || frac < 0.3) col = '#ff8a55';
    else if (player.holding) col = '#ffd27c';
    g.fillStyle = col;
    if (frac > 0.01) { rr(g, bx, by, Math.max(4, bw * frac), bh, 3); g.fill(); }
    g.font = '600 12px "Bahnschrift Condensed", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    if ('letterSpacing' in g) g.letterSpacing = '2.4px';
    g.fillStyle = player.gasp > 0 ? '#ffab7c' : (player.holding ? '#ffe0a4' : 'rgba(232,218,195,.88)');
    g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 5;
    const label = player.gasp > 0 ? 'СРЫВ ДЫХАНИЯ' : (player.holding ? 'ЗАТАИЛСЯ' : 'ДЫХАНИЕ');
    g.fillText(label, player.x, by - 9);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    g.restore();
  }

  function drawWinDoor(g, t) {
    if (screen !== 'winning' && screen !== 'victory') return;
    const prog = screen === 'victory' ? 1 : easeOut(1 - clamp(winT / 1.35, 0, 1));
    g.save();
    // свет внутри дверного проёма
    gothicPath(g, 310, 90, 330, 204, 124); g.save(); g.clip();
    const dg = g.createLinearGradient(0, 120, 0, 332);
    dg.addColorStop(0, 'rgba(255,244,208,' + (0.5 + 0.45 * prog) + ')');
    dg.addColorStop(0.55, 'rgba(255,196,112,' + (0.5 + 0.42 * prog) + ')');
    dg.addColorStop(1, 'rgba(240,130,52,' + (0.5 + 0.4 * prog) + ')');
    g.fillStyle = dg; g.fillRect(205, 100, 210, 240);
    // силуэт приоткрытой створки
    g.fillStyle = 'rgba(30,18,10,' + (0.7 - 0.35 * prog) + ')';
    g.beginPath(); g.moveTo(310, 116); g.lineTo(402, 140); g.lineTo(402, 330); g.lineTo(310, 330); g.closePath(); g.fill();
    g.restore();
    gothicPath(g, 310, 90, 330, 204, 124); g.strokeStyle = 'rgba(255,225,170,' + (0.4 + 0.5 * prog) + ')'; g.lineWidth = 4; g.stroke();

    g.globalCompositeOperation = 'lighter';
    const rad = 190 + 300 * prog;
    const halo = g.createRadialGradient(310, 230, 10, 310, 230, rad);
    halo.addColorStop(0, 'rgba(255,214,150,' + (0.5 * prog) + ')');
    halo.addColorStop(0.4, 'rgba(255,164,80,' + (0.26 * prog) + ')');
    halo.addColorStop(1, 'rgba(255,130,40,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(310, 230, rad, 0, TAU); g.fill();
    const beam = g.createLinearGradient(300, 240, 520, 880);
    beam.addColorStop(0, 'rgba(255,200,120,' + (0.3 * prog) + ')');
    beam.addColorStop(1, 'rgba(255,150,70,0)');
    g.fillStyle = beam;
    g.beginPath(); g.moveTo(220, 250); g.lineTo(404, 250); g.lineTo(820, 900); g.lineTo(120, 900); g.closePath(); g.fill();
    g.restore();
  }

  function drawPlayer(g, t) {
    const p = player;
    const running = p.moving && p.mode === 'run';
    const sneaking = p.moving && p.mode === 'sneak';
    g.save();
    // тень
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.beginPath(); g.ellipse(p.x + 4, p.y + 4, 31 + (p.holding ? 5 : 0), 10, 0, 0, TAU); g.fill();

    const crouch = p.holding ? 8 : sneaking ? 6 : 0;
    const jitter = p.gasp > 0 ? Math.sin(t * 46) * 1.4 * (p.gasp / CFG.gaspTime) : 0;
    g.translate(p.x + jitter, p.y + crouch);
    g.scale(p.facing, 1);

    const bob = p.moving ? Math.abs(Math.sin(p.phase)) * (running ? 5.5 : sneaking ? 2.2 : 3.4) : (Math.sin(t * 2.1) * 0.9 + 0.9);
    const gaspBob = p.gasp > 0 ? Math.abs(Math.sin(t * 26)) * 2.2 * (p.gasp / CFG.gaspTime) : 0;
    const by = -bob - gaspBob;
    const stride = p.moving ? Math.sin(p.phase) * (running ? 18 : sneaking ? 7 : 11) : 0;
    const action = p.action;
    const lighting = action && action.type === 'light';
    const placing = action && action.type === 'place';

    // сапоги
    function boot(fx, col) {
      g.fillStyle = col;
      rr(g, fx - 12, -10, 26, 12, 5); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 1.6; g.stroke();
      g.fillStyle = 'rgba(150,200,200,.14)'; rr(g, fx - 8, -9, 15, 2.6, 1.3); g.fill();
    }
    boot(-stride - 4, '#14201f');
    boot(stride + 2, '#1c2b2c');

    // балахон
    g.beginPath();
    g.moveTo(-19, -94 + by);
    g.bezierCurveTo(-29, -74 + by, -32, -38 + by * 0.6, -27 + stride * 0.2, -8);
    g.quadraticCurveTo(-14, -2, -3 + stride * 0.12, -11);
    g.quadraticCurveTo(11, -3, 25 - stride * 0.15, -10);
    g.bezierCurveTo(31, -40 + by * 0.6, 28, -74 + by, 17, -94 + by);
    g.closePath();
    const robe = g.createLinearGradient(-28, -102, 26, -6);
    robe.addColorStop(0, '#3a5d63'); robe.addColorStop(0.42, '#234048'); robe.addColorStop(0.82, '#152a30'); robe.addColorStop(1, '#0c191d');
    g.fillStyle = robe; g.fill();
    g.strokeStyle = 'rgba(5,11,13,.8)'; g.lineWidth = 2; g.stroke();
    // складки
    g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-9, -82 + by); g.quadraticCurveTo(-14, -48, -13, -18); g.stroke();
    g.beginPath(); g.moveTo(8, -82 + by); g.quadraticCurveTo(13, -50, 12, -20); g.stroke();
    // тёплая оторочка
    g.strokeStyle = 'rgba(226,170,96,.45)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(17, -92 + by); g.bezierCurveTo(27, -70 + by, 29, -40 + by * 0.6, 25 - stride * 0.15, -12); g.stroke();
    g.strokeStyle = 'rgba(226,170,96,.26)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-22, -13); g.quadraticCurveTo(-10, -5, 0, -13); g.quadraticCurveTo(11, -5, 22, -13); g.stroke();
    // блик слева
    g.strokeStyle = 'rgba(150,205,210,.16)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-18, -88 + by); g.quadraticCurveTo(-27, -62 + by, -25, -24); g.stroke();

    // сумка через плечо
    g.save();
    g.translate(-24, -66 + by); g.rotate(-0.14);
    g.fillStyle = 'rgba(0,0,0,.32)'; rr(g, -19, -15, 36, 38, 9); g.fill();
    const bag = g.createLinearGradient(-20, -20, 18, 20);
    bag.addColorStop(0, '#80583a'); bag.addColorStop(0.55, '#56371f'); bag.addColorStop(1, '#2d1b0e');
    g.fillStyle = bag; rr(g, -20, -19, 34, 36, 9); g.fill();
    g.strokeStyle = '#2a180b'; g.lineWidth = 1.8; g.stroke();
    g.fillStyle = '#8e6340'; g.beginPath(); g.moveTo(-21, -18); g.quadraticCurveTo(0, -30, 15, -18); g.quadraticCurveTo(2, -7, -21, -12); g.closePath(); g.fill();
    g.strokeStyle = '#2a180b'; g.lineWidth = 1.4; g.stroke();
    g.fillStyle = '#dca85c'; rr(g, -6, -11, 7, 8, 2); g.fill();
    g.strokeStyle = 'rgba(60,35,15,.8)'; g.lineWidth = 1; g.stroke();
    // ремень
    g.strokeStyle = '#7a5232'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(8, 5); g.quadraticCurveTo(24, -22, 22, -42); g.stroke();
    g.strokeStyle = 'rgba(230,180,110,.3)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(10, 5); g.quadraticCurveTo(25, -22, 23, -42); g.stroke();
    g.restore();

    // капюшон
    g.save();
    // развевающийся конец шарфа
    g.fillStyle = '#bf8340';
    g.beginPath(); g.moveTo(-18, -92 + by); g.quadraticCurveTo(-32, -88 + by + Math.sin(t * 3.2) * 2, -39, -78 + by); g.quadraticCurveTo(-27, -78 + by, -16, -82 + by); g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(-27, -98 + by);
    g.bezierCurveTo(-32, -117 + by, -17, -136 + by, 2, -135 + by);
    g.bezierCurveTo(21, -134 + by, 33, -117 + by, 29, -100 + by);
    g.bezierCurveTo(29, -87 + by, 18, -78 + by, 1, -77 + by);
    g.bezierCurveTo(-13, -77 + by, -24, -84 + by, -27, -98 + by);
    g.closePath();
    const hood = g.createLinearGradient(-30, -136 + by, 30, -78 + by);
    hood.addColorStop(0, '#43676d'); hood.addColorStop(0.42, '#294b52'); hood.addColorStop(0.8, '#172f35'); hood.addColorStop(1, '#0e2024');
    g.fillStyle = hood; g.fill();
    g.strokeStyle = 'rgba(5,11,13,.85)'; g.lineWidth = 2.2; g.stroke();
    // складка на макушке
    g.strokeStyle = 'rgba(160,215,220,.2)'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-19, -115 + by); g.quadraticCurveTo(-2, -131 + by, 15, -125 + by); g.stroke();
    // проём капюшона
    g.save();
    g.translate(13, -103 + by); g.rotate(-0.12);
    g.fillStyle = '#050b0d'; g.beginPath(); g.ellipse(0, 0, 12.5, 16.5, 0, 0, TAU); g.fill();
    // лицо в профиль
    const face = g.createLinearGradient(-4, -10, 10, 10);
    face.addColorStop(0, '#e7b582'); face.addColorStop(0.65, '#c18a58'); face.addColorStop(1, '#7d5233');
    g.fillStyle = face;
    g.beginPath(); g.ellipse(4, -2, 7.5, 11.5, 0.08, 0, TAU); g.fill();
    // глаз
    g.strokeStyle = '#2b1a10'; g.lineWidth = 1.7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(3, -4.5); g.lineTo(9, -5); g.stroke();
    g.fillStyle = '#1a0f0a'; g.beginPath(); g.arc(7, -5, 1.25, 0, TAU); g.fill();
    // шарф на лице
    g.fillStyle = '#dc9d49';
    g.beginPath(); g.moveTo(-8, 4); g.quadraticCurveTo(3, 10, 13, 4); g.quadraticCurveTo(15, 11, 9, 14); g.quadraticCurveTo(-2, 16, -10, 9); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(90,50,15,.55)'; g.lineWidth = 1.3; g.stroke();
    g.strokeStyle = 'rgba(255,210,140,.35)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-6, 6); g.quadraticCurveTo(3, 11, 12, 6); g.stroke();
    g.restore();
    // тёплый кант капюшона
    g.strokeStyle = 'rgba(245,190,110,.4)'; g.lineWidth = 2.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -134 + by); g.bezierCurveTo(21, -133 + by, 32, -117 + by, 28.5, -100 + by); g.stroke();
    g.restore();

    // передняя рука
    const shX = 12, shY = -87 + by;
    let hx, hy, ex, ey;
    if (lighting) { hx = 48; hy = -76 + by * 0.6; ex = 36; ey = -84 + by * 0.7; }
    else if (placing) { hx = 43; hy = -46 + by * 0.3; ex = 33; ey = -68 + by * 0.6; }
    else if (p.holding) { hx = 19; hy = -62 + by * 0.6; ex = 27; ey = -76 + by * 0.7; }
    else { hx = 27; hy = -57 + by * 0.7; ex = 30; ey = -73 + by * 0.8; }
    if (p.moving) { hx += Math.sin(p.phase) * (running ? 8 : 4); hy -= Math.abs(Math.cos(p.phase)) * 2; }
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = '#1a3238'; g.lineWidth = 15;
    g.beginPath(); g.moveTo(shX, shY); g.quadraticCurveTo(ex, ey, hx, hy); g.stroke();
    g.strokeStyle = '#34585f'; g.lineWidth = 9;
    g.beginPath(); g.moveTo(shX - 1, shY - 1); g.quadraticCurveTo(ex - 1, ey - 1, hx - 1, hy - 1); g.stroke();
    g.strokeStyle = 'rgba(245,190,110,.32)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(shX, shY + 5); g.quadraticCurveTo(ex, ey + 5, hx, hy + 4); g.stroke();
    // кисть
    g.fillStyle = '#d7a16c'; g.beginPath(); g.arc(hx + 2, hy + 1, 6.5, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(70,35,12,.6)'; g.lineWidth = 1.4; g.stroke();

    // запасная свеча в руке
    if (p.spare > 0 && !lighting) {
      g.save();
      if (placing) { g.translate(hx + 5, hy - 1); g.rotate(0.04); }
      else { g.translate(hx + 3, hy - 2); g.rotate(0.16); }
      const cg = g.createLinearGradient(-4, 0, 4, 0);
      cg.addColorStop(0, '#a88d62'); cg.addColorStop(0.45, '#f0dfb9'); cg.addColorStop(1, '#9a825b');
      g.fillStyle = cg; rr(g, -4, -23, 8, 25, 2.5); g.fill();
      g.fillStyle = 'rgba(255,244,215,.75)'; rr(g, -4, -23, 8, 4, 2); g.fill();
      g.strokeStyle = '#201a14'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -23); g.lineTo(0.6, -28); g.stroke();
      g.restore();
    }

    // спичка при зажигании
    if (lighting) {
      const mx = hx + 3, my = hy - 2;
      g.save();
      g.strokeStyle = '#d4b483'; g.lineWidth = 2.4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(mx - 5, my + 5); g.lineTo(mx + 8, my - 8); g.stroke();
      const flick = 0.75 + 0.25 * Math.sin(t * 27) + 0.1 * Math.sin(t * 41);
      const fl = g.createRadialGradient(mx + 9, my - 11, 0, mx + 9, my - 11, 26 * flick);
      fl.addColorStop(0, 'rgba(255,225,160,.9)'); fl.addColorStop(0.35, 'rgba(255,160,60,.5)'); fl.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = fl; g.beginPath(); g.arc(mx + 9, my - 11, 26 * flick, 0, TAU); g.fill();
      g.fillStyle = '#ffbe55';
      g.beginPath(); g.moveTo(mx + 9, my - 2); g.quadraticCurveTo(mx + 4, my - 10, mx + 10 + Math.sin(t * 22) * 1.5, my - 22 * flick); g.quadraticCurveTo(mx + 15, my - 10, mx + 9, my - 2); g.fill();
      g.fillStyle = '#fff4cf'; g.beginPath(); g.ellipse(mx + 9.5, my - 9, 2.4, 4, 0, 0, TAU); g.fill();
      g.restore();
    }
    g.restore();
  }

  /* --------------------------- Плакальщик --------------------------- */
  function drawFinger(g, x, y, ang, len, thick, front) {
    const tx = x + Math.cos(ang) * len, ty = y + Math.sin(ang) * len;
    g.strokeStyle = 'rgba(40,31,20,.55)'; g.lineWidth = thick + 2.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
    g.strokeStyle = front ? '#c9b790' : '#a89674'; g.lineWidth = thick;
    g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
    g.strokeStyle = 'rgba(248,236,208,.4)'; g.lineWidth = Math.max(1.6, thick * 0.28);
    g.beginPath(); g.moveTo(x + Math.cos(ang + 1.57) * thick * 0.18, y + Math.sin(ang + 1.57) * thick * 0.18);
    g.lineTo(tx + Math.cos(ang + 1.57) * thick * 0.18, ty + Math.sin(ang + 1.57) * thick * 0.18); g.stroke();
    // латунный напёрсток
    const gx = tx + Math.cos(ang) * 5, gy = ty + Math.sin(ang) * 5;
    g.save(); g.translate(gx, gy); g.rotate(ang);
    const grd = g.createLinearGradient(0, -8, 0, 8);
    grd.addColorStop(0, '#f6d587'); grd.addColorStop(0.45, '#c8983f'); grd.addColorStop(1, '#77511e');
    g.fillStyle = grd; rr(g, -7.5, -8, 19, 16, 5.5); g.fill();
    g.strokeStyle = 'rgba(50,32,10,.85)'; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = 'rgba(255,240,190,.55)'; rr(g, -3, -5.5, 9, 3, 1.5); g.fill();
    g.fillStyle = 'rgba(70,45,14,.45)';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(4, -4 + i * 4, 1, 0, TAU); g.fill(); }
    g.restore();
  }

  function drawMonsterArm(g, sh, ctrl, hand, handAng, mul, front, t) {
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(34,26,17,.5)'; g.lineWidth = 30 * mul;
    g.beginPath(); g.moveTo(sh[0], sh[1] + 3); g.quadraticCurveTo(ctrl[0], ctrl[1] + 4, hand[0], hand[1] + 3); g.stroke();
    g.strokeStyle = front ? '#a89674' : '#8a7a5e'; g.lineWidth = 26 * mul;
    g.beginPath(); g.moveTo(sh[0], sh[1]); g.quadraticCurveTo(ctrl[0], ctrl[1], hand[0], hand[1]); g.stroke();
    g.strokeStyle = front ? '#cdbb94' : '#ad9b79'; g.lineWidth = 15 * mul;
    g.beginPath(); g.moveTo(sh[0] - 2, sh[1] - 3); g.quadraticCurveTo(ctrl[0] - 2, ctrl[1] - 3, hand[0] - 1, hand[1] - 3); g.stroke();
    g.strokeStyle = 'rgba(248,236,208,.38)'; g.lineWidth = 4.5 * mul;
    g.beginPath(); g.moveTo(sh[0] - 4, sh[1] - 5); g.quadraticCurveTo(ctrl[0] - 4, ctrl[1] - 5, hand[0] - 3, hand[1] - 5); g.stroke();
    // восковые наплывы на локте
    g.fillStyle = front ? '#e0d0ab' : '#c4b38e';
    g.beginPath(); g.ellipse(ctrl[0], ctrl[1] + 5 * mul, 10 * mul, 5 * mul, 0.2, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(ctrl[0] + 3 * mul, ctrl[1] + 19 * mul, 4.5 * mul, 11 * mul, 0.12, 0, TAU); g.fill();
    // ладонь
    g.save();
    g.translate(hand[0], hand[1]); g.rotate(handAng);
    const pg = g.createLinearGradient(-16, -14, 18, 14);
    pg.addColorStop(0, front ? '#e3d3ad' : '#c9b994'); pg.addColorStop(1, front ? '#a3906c' : '#8e7d5d');
    g.fillStyle = pg; g.beginPath(); g.ellipse(0, 0, 18 * mul, 15 * mul, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(45,33,20,.6)'; g.lineWidth = 1.8; g.stroke();
    g.restore();
    // пальцы
    const offs = [-0.62, -0.24, 0.13, 0.49], lens = [25, 32, 35, 28];
    for (let i = 0; i < 4; i++) {
      const a = handAng + offs[i] + Math.sin(t * 2.2 + i * 1.7 + (front ? 0 : 2.1)) * 0.06;
      const side = (i - 1.5) * 6.5 * mul;
      const bx = hand[0] + Math.cos(handAng) * 11 * mul + Math.cos(a + Math.PI / 2) * side;
      const by = hand[1] + Math.sin(handAng) * 11 * mul + Math.sin(a + Math.PI / 2) * side;
      drawFinger(g, bx, by, a, lens[i] * mul, 8.6 * mul, front);
    }
    // большой палец
    drawFinger(g, hand[0] - Math.cos(handAng) * 2, hand[1] - Math.sin(handAng) * 2, handAng - 1.05, 22 * mul, 8.4 * mul, front);
  }

  function drawMonster(g, t) {
    const m = monster;
    const active = m.state !== 'statue';
    const walk = m.walkBlend;
    const bob = Math.abs(Math.sin(m.phase)) * 5 * walk + (active ? Math.sin(t * 1.7) * 1.2 : 0);
    const stride = Math.sin(m.phase) * 17 * walk;
    const shiver = m.state === 'wake' ? Math.sin(t * 47) * 2.2 * clamp(m.t / CFG.wakeTime, 0, 1) : 0;
    const reach = m.armReach;
    const snuffAmt = m.state === 'snuff' ? clamp(m.lean + (m.t < 0.3 ? (0.3 - m.t) * 2 : 0), -0.2, 1.15) : 0;
    const glow = active ? (m.state === 'wake' ? 1.6 : 1) : 0;

    g.save();
    // тень
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath(); g.ellipse(m.x + 4, m.y + 5, 64, 18, 0, 0, TAU); g.fill();
    g.translate(m.x + shiver, m.y);
    g.scale(m.facing, 1);

    /* ноги */
    function leg(offX, strideF, dark) {
      const hipX = offX, hipY = -98, footX = offX + strideF, footY = -5;
      g.lineCap = 'round';
      g.strokeStyle = dark ? '#4c4233' : '#5e5340'; g.lineWidth = 34;
      g.beginPath(); g.moveTo(hipX, hipY); g.quadraticCurveTo(hipX + strideF * 0.25, -52, footX, footY - 9); g.stroke();
      g.strokeStyle = dark ? '#77684f' : '#918063'; g.lineWidth = 21;
      g.beginPath(); g.moveTo(hipX - 1, hipY); g.quadraticCurveTo(hipX + strideF * 0.25 - 1, -53, footX - 1, footY - 10); g.stroke();
      g.strokeStyle = 'rgba(225,205,165,.35)'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(hipX - 6, hipY - 4); g.quadraticCurveTo(hipX + strideF * 0.25 - 6, -55, footX - 6, footY - 13); g.stroke();
      // ступня
      const fg = g.createLinearGradient(footX - 18, footY - 10, footX + 36, footY + 10);
      fg.addColorStop(0, dark ? '#988767' : '#beac86'); fg.addColorStop(1, dark ? '#6e6049' : '#8e7c5b');
      g.fillStyle = fg; g.beginPath(); g.ellipse(footX + 15, footY, 31, 11, 0.04, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(35,27,18,.6)'; g.lineWidth = 1.8; g.stroke();
      // потёк воска на пятке
      g.fillStyle = dark ? '#8a7a5d' : '#d2c19c';
      g.beginPath(); g.ellipse(footX - 5, footY - 14, 6, 10, 0.1, 0, TAU); g.fill();
    }
    leg(15, -stride, true);
    leg(-13, stride, false);

    /* верхняя часть тела */
    g.translate(0, -bob);
    g.translate(0, -98); g.rotate(m.lean * 0.27 + (active ? Math.sin(t * 1.9) * 0.015 : 0)); g.translate(0, 98);

    // лоскуты воска на бёдрах
    const tatters = [[-36, -68, 11, 0.60], [-22, -55, 12, 0.8], [-9, -64, 11, 0.66], [5, -51, 10, 0.82], [19, -62, 12, 0.62], [32, -73, 9, 0.8]];
    for (let i = 0; i < tatters.length; i++) {
      const q = tatters[i], sw = Math.sin(t * 1.8 + i) * 3 + stride * 0.15;
      g.fillStyle = 'rgba(' + Math.floor(188 + i * 5) + ',' + Math.floor(170 + i * 4) + ',132,' + q[3] + ')';
      g.beginPath(); g.moveTo(q[0] - 6, -108);
      g.lineTo(q[0] + 6, -108);
      g.quadraticCurveTo(q[0] + 7 + sw * 0.4, (q[1] - 108) / 2, q[0] + 2 + sw, q[1]);
      g.lineTo(q[0] - 3 + sw, q[1] - 7);
      g.quadraticCurveTo(q[0] - 6, (q[1] - 108) / 2, q[0] - 6, -108);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(40,31,20,.35)'; g.lineWidth = 1.3; g.stroke();
    }

    // дальняя рука
    const bsh = [-30, -192];
    const bctrl = [-50 + 30 * reach, -154 - 20 * reach + Math.sin(m.phase) * 4 * walk];
    const bhand = [-43 + 68 * reach + 16 * snuffAmt, -112 - 22 * reach - 6 * snuffAmt];
    const bang = lerp(1.34, 0.42, reach) + 0.5 * snuffAmt;
    drawMonsterArm(g, bsh, bctrl, bhand, bang, 0.9, false, t);

    // торс
    g.beginPath();
    g.moveTo(-36, -193);
    g.bezierCurveTo(-45, -170, -40, -132, -27, -104);
    g.lineTo(-22, -91); g.lineTo(24, -91); g.lineTo(28, -104);
    g.bezierCurveTo(42, -134, 46, -170, 36, -193);
    g.bezierCurveTo(20, -204, -20, -204, -36, -193);
    g.closePath();
    const tg = g.createLinearGradient(-42, -200, 42, -94);
    tg.addColorStop(0, '#ecdcb6'); tg.addColorStop(0.33, '#cdbc95'); tg.addColorStop(0.72, '#9d8b69'); tg.addColorStop(1, '#6f5f44');
    g.fillStyle = tg; g.fill();
    g.strokeStyle = 'rgba(38,29,18,.85)'; g.lineWidth = 2.6; g.stroke();
    g.save(); g.clip();
    // тени по краям
    let shd = g.createLinearGradient(-42, 0, 42, 0);
    shd.addColorStop(0, 'rgba(20,15,10,.45)'); shd.addColorStop(0.24, 'rgba(20,15,10,0)');
    shd.addColorStop(0.76, 'rgba(20,15,10,0)'); shd.addColorStop(1, 'rgba(20,15,10,.45)');
    g.fillStyle = shd; g.fillRect(-50, -210, 100, 130);
    // рёбра
    for (let i = 0; i < 4; i++) {
      const ry = -179 + i * 18;
      g.strokeStyle = 'rgba(63,48,29,.7)'; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-2, ry); g.bezierCurveTo(-12, ry - 6, -25, ry - 2, -33, ry + 6); g.stroke();
      g.beginPath(); g.moveTo(2, ry); g.bezierCurveTo(12, ry - 6, 26, ry - 3, 35, ry + 5); g.stroke();
      g.strokeStyle = 'rgba(250,238,210,.35)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-3, ry - 4); g.bezierCurveTo(-12, ry - 10, -24, ry - 6, -31, ry + 1); g.stroke();
      g.beginPath(); g.moveTo(3, ry - 4); g.bezierCurveTo(12, ry - 10, 25, ry - 7, 33, ry); g.stroke();
    }
    // грудина — восковая струя
    g.strokeStyle = 'rgba(78,60,38,.6)'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -188); g.lineTo(0, -119); g.stroke();
    g.strokeStyle = 'rgba(246,234,204,.8)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(-1, -188); g.lineTo(-1, -121); g.stroke();
    // наплывы и трещины
    g.fillStyle = 'rgba(244,232,203,.75)';
    [[14, -160, 5, 18], [-17, -140, 4, 14], [22, -122, 5, 12], [-8, -112, 4, 10]].forEach(function (d) {
      g.beginPath(); g.ellipse(d[0], d[1], d[2], d[3], 0.08, 0, TAU); g.fill();
    });
    g.strokeStyle = 'rgba(48,35,20,.6)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(16, -196); g.lineTo(11, -182); g.lineTo(17, -172); g.stroke();
    g.beginPath(); g.moveTo(-20, -178); g.lineTo(-15, -166); g.lineTo(-21, -158); g.stroke();
    g.restore();

    // восковые плечи
    [[-34, -191, 18], [34, -191, 18]].forEach(function (s) {
      const sg = g.createRadialGradient(s[0] - 5, s[1] - 6, 2, s[0], s[1], s[2]);
      sg.addColorStop(0, '#f0e1bd'); sg.addColorStop(0.65, '#c1af88'); sg.addColorStop(1, '#847253');
      g.fillStyle = sg; g.beginPath(); g.arc(s[0], s[1], s[2], 0, TAU); g.fill();
      g.strokeStyle = 'rgba(45,33,20,.55)'; g.lineWidth = 1.8; g.stroke();
    });

    // голова
    g.save();
    const headTilt = Math.sin(t * 1.3) * 0.025 + (m.state === 'search' ? Math.sin(t * 2.9 + m.searchSeed) * 0.24 : 0) - m.lean * 0.17;
    g.translate(3, -220);
    g.rotate(headTilt + Math.sin(t * 1.1) * 0.015);
    // шея
    g.strokeStyle = '#8f7e60'; g.lineWidth = 26; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-2, 24); g.lineTo(-1, 8); g.stroke();
    g.strokeStyle = '#bfae88'; g.lineWidth = 13;
    g.beginPath(); g.moveTo(-3, 22); g.lineTo(-2, 9); g.stroke();

    // рога-фитили (за черепом)
    const hornCol = active ? '#3d3129' : '#322924';
    function horn(pts, w) {
      g.strokeStyle = hornCol; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 2; i += 2) g.quadraticCurveTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      g.stroke();
    }
    const hornEnds = [];
    horn([[-14, -34], [-24, -52], [-30, -68], [-44, -80]], 5.2);
    horn([[-26, -56], [-38, -58], [-48, -52], [-52, -42]], 3.6); hornEnds.push([-52, -42]);
    horn([[-31, -68], [-26, -80], [-28, -90], [-21, -99]], 3.2); hornEnds.push([-21, -99]);
    horn([[0, -39], [2, -58], [8, -74], [2, -93]], 4.8); hornEnds.push([2, -93]);
    horn([[3, -60], [-8, -70], [-12, -82], [-18, -89]], 3.0); hornEnds.push([-18, -89]);
    horn([[18, -35], [30, -50], [38, -64], [53, -73]], 5.2); hornEnds.push([53, -73]);
    horn([[34, -54], [44, -52], [52, -44], [59, -35]], 3.6); hornEnds.push([59, -35]);
    horn([[40, -66], [36, -78], [40, -88], [34, -97]], 3.2); hornEnds.push([34, -97]);
    hornEnds.push([-44, -80]);
    // тлеющие кончики
    for (let i = 0; i < hornEnds.length; i++) {
      const e = hornEnds[i];
      const pu = active ? (0.65 + 0.35 * Math.sin(t * 5 + i * 1.7)) : 0;
      if (active) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const rr2 = 11 + 5 * pu + (m.state === 'wake' ? 10 : 0);
        const hg2 = g.createRadialGradient(e[0], e[1], 0, e[0], e[1], rr2 * 1.7);
        hg2.addColorStop(0, 'rgba(255,190,100,' + (0.8 * pu) + ')'); hg2.addColorStop(0.5, 'rgba(255,120,40,' + (0.3 * pu) + ')'); hg2.addColorStop(1, 'rgba(255,90,20,0)');
        g.fillStyle = hg2; g.beginPath(); g.arc(e[0], e[1], rr2 * 1.7, 0, TAU); g.fill();
        g.restore();
        g.fillStyle = 'rgba(255,200,110,' + (0.75 + 0.25 * pu) + ')'; g.beginPath(); g.arc(e[0], e[1], 2.6 + pu, 0, TAU); g.fill();
      } else {
        g.fillStyle = '#4d3f34'; g.beginPath(); g.arc(e[0], e[1], 2.4, 0, TAU); g.fill();
      }
    }

    // череп
    g.beginPath();
    g.moveTo(0, -40);
    g.bezierCurveTo(24, -40, 34, -22, 33, -2);
    g.bezierCurveTo(33, 18, 22, 36, 4, 40);
    g.bezierCurveTo(-14, 42, -28, 28, -31, 8);
    g.bezierCurveTo(-34, -12, -24, -36, 0, -40);
    g.closePath();
    const sg = g.createLinearGradient(-32, -40, 32, 40);
    sg.addColorStop(0, '#f2e4bf'); sg.addColorStop(0.38, '#d6c59e'); sg.addColorStop(0.75, '#a8946f'); sg.addColorStop(1, '#7e6d50');
    g.fillStyle = sg; g.fill();
    g.strokeStyle = 'rgba(38,29,18,.85)'; g.lineWidth = 2.6; g.stroke();
    // трещины на лбу и щеке
    g.strokeStyle = 'rgba(58,43,26,.65)'; g.lineWidth = 1.8; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-6, -36); g.lineTo(-2, -26); g.lineTo(-8, -19); g.stroke();
    g.beginPath(); g.moveTo(-22, -14); g.lineTo(-26, -4); g.lineTo(-22, 3); g.stroke();
    g.beginPath(); g.moveTo(24, 4); g.lineTo(28, 12); g.lineTo(24, 19); g.stroke();
    // скулы
    g.strokeStyle = 'rgba(70,52,31,.45)'; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(-25, 14); g.quadraticCurveTo(-18, 22, -8, 24); g.stroke();
    g.beginPath(); g.moveTo(29, 12); g.quadraticCurveTo(24, 21, 14, 24); g.stroke();

    // глазницы
    const glint = active ? (m.state === 'wake' ? 0.65 : 0.42) : 0.12;
    [[-12, -9, 10.5, 13.5, -0.1], [13, -8, 10, 13, 0.12]].forEach(function (e, i) {
      const eg = g.createRadialGradient(e[0], e[1] + 2, 1, e[0], e[1], e[3]);
      eg.addColorStop(0, '#010303'); eg.addColorStop(0.7, '#050808'); eg.addColorStop(1, '#1c1913');
      g.fillStyle = eg; g.beginPath(); g.ellipse(e[0], e[1], e[2], e[3], e[4], 0, TAU); g.fill();
      g.strokeStyle = 'rgba(50,36,22,.7)'; g.lineWidth = 2; g.stroke();
      // блик-искорка
      g.fillStyle = 'rgba(255,186,104,' + glint + ')';
      g.beginPath(); g.arc(e[0] + (i ? 2 : -2), e[1] + 2, 2.2, 0, TAU); g.fill();
      if (active) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const eg2 = g.createRadialGradient(e[0], e[1] + 2, 0, e[0], e[1] + 2, 13);
        eg2.addColorStop(0, 'rgba(255,140,50,' + (0.35 * glint) + ')'); eg2.addColorStop(1, 'rgba(255,100,30,0)');
        g.fillStyle = eg2; g.beginPath(); g.arc(e[0], e[1] + 2, 13, 0, TAU); g.fill(); g.restore();
      }
    });
    // нос
    g.fillStyle = '#16110d';
    g.beginPath(); g.moveTo(1, 2); g.quadraticCurveTo(6, 9, 4, 14); g.quadraticCurveTo(1, 16, -3, 14); g.quadraticCurveTo(-4, 9, 1, 2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(238,220,180,.3)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(1, 3); g.quadraticCurveTo(4, 8, 3, 12); g.stroke();

    // восковые слёзы
    g.strokeStyle = 'rgba(247,236,208,.8)'; g.lineWidth = 3.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-20, -2); g.quadraticCurveTo(-24, 8, -20, 18); g.stroke();
    g.fillStyle = '#f0e1bb'; g.beginPath(); g.ellipse(-20, 20, 3.6, 5, 0, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(22, -1); g.quadraticCurveTo(26, 6, 23, 13); g.strokeStyle = 'rgba(247,236,208,.65)'; g.stroke();
    g.beginPath(); g.ellipse(23, 15, 3, 4.2, 0, 0, TAU); g.fill();

    // рот: тёмный проём, восковые зубы
    const open = 1 + 0.16 * reach + (m.state === 'wake' ? 0.25 * Math.abs(Math.sin(t * 13)) : 0);
    g.save();
    g.translate(3, 25); g.scale(1, open);
    g.fillStyle = '#0b0807'; g.beginPath(); g.ellipse(0, 0, 15.5, 8.8, 0.03, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(40,28,18,.85)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#dccca5';
    [-9, -4.2, 0.8, 5.8].forEach(function (tx) {
      rr(g, tx - 1.7, -8.2, 3.4, 8, 1); g.fill();
      rr(g, tx - 1.6 + 1.2, 1, 3.2, 7.2, 1); g.fill();
    });
    g.strokeStyle = 'rgba(70,52,30,.6)'; g.lineWidth = 1;
    [-9, -4.2, 0.8, 5.8].forEach(function (tx) { g.beginPath(); g.moveTo(tx, -7.5); g.lineTo(tx, 0.4); g.moveTo(tx + 1.2, 1.5); g.lineTo(tx + 1.2, 7.8); g.stroke(); });
    // восковая печать в углу рта
    g.fillStyle = 'rgba(238,224,190,.85)';
    g.beginPath(); g.moveTo(11, 4); g.quadraticCurveTo(17, 6, 19, 15); g.quadraticCurveTo(12, 12, 9, 7); g.closePath(); g.fill();
    g.restore();

    // блик на темени
    g.strokeStyle = 'rgba(255,246,220,.4)'; g.lineWidth = 3.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-14, -28); g.quadraticCurveTo(-4, -36, 8, -34); g.stroke();
    g.restore(); // голова

    // ближняя рука
    const fsh = [36, -194];
    const fctrl = [58 + 14 * reach - 26 * snuffAmt, -162 + 2 * reach + 26 * snuffAmt + Math.sin(m.phase) * 4 * walk];
    const fhand = [50 + 42 * reach - 62 * snuffAmt + Math.sin(t * 2.6) * 1.6, -114 - 36 * reach + 2 * snuffAmt + Math.cos(t * 2.2) * 1.6];
    const fang = lerp(1.25, 0.12, reach) + 0.9 * snuffAmt;
    drawMonsterArm(g, fsh, fctrl, fhand, fang, 1, true, t);

    // брызги воска с пальцев при гашении
    if (m.state === 'snuff' && m.t < 0.45) {
      g.fillStyle = 'rgba(250,236,205,.5)';
      const dx = fhand[0] + Math.cos(fang) * 34 + Math.sin(t * 31) * 2, dy = fhand[1] + Math.sin(fang) * 34 + ((t * 90) % 30);
      g.beginPath(); g.ellipse(dx, dy, 2.5, 6 + (t * 10) % 8, 0.1, 0, TAU); g.fill();
    }

    g.restore();
  }

  /* =====================================================================
     КАДР, HUD, ЦИКЛ
     ===================================================================== */
  let grainPattern = null, emberT = 0, winFxT = 0, lastStatusSig = '?|?', lastPipsSig = -1, lastHudExit = -1, lastSpare = -1;

  function drawGrain() {
    if (!grainPattern) grainPattern = ctx.createPattern(grainCanvas, 'repeat');
    const ox = Math.floor(Math.random() * 256), oy = Math.floor(Math.random() * 256);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.translate(-ox, -oy);
    ctx.fillStyle = grainPattern;
    ctx.fillRect(ox, oy, W, H);
    ctx.restore();
  }

  function drawFrame() {
    const t = worldTime;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bgCanvas, 0, 0);
    drawWinDoor(ctx, t);
    drawLightBeamDust(ctx, t);

    const actors = [];
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      actors.push({ y: h.y, draw: function () { drawHolder(ctx, h, t); } });
    }
    if (screen !== 'title') {
      actors.push({ y: player.y, draw: function () { drawPlayer(ctx, t); } });
      actors.push({ y: monster.y + 18, draw: function () { drawMonster(ctx, t); } });
    }
    actors.sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < actors.length; i++) actors[i].draw();

    drawWarmLights(ctx, t);
    for (let i = 0; i < holders.length; i++) if (holders[i].lit) drawFlame(ctx, holders[i], t);
    drawParticles(ctx);
    drawClues(ctx, t);
    if (screen !== 'title') drawActionAndBreath(ctx, t);

    ctx.drawImage(vignetteCanvas, 0, 0);
    drawGrain();
  }

  function initHudPips() {
    const pips = $('pips');
    pips.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const s = document.createElement('span'); s.className = 'pip'; pips.appendChild(s);
    }
  }

  function updateHud(force) {
    const exit = exitLitCount();
    if (force || exit !== lastHudExit) {
      lastHudExit = exit;
      $('remainLine').textContent = exit >= 4 ? 'ВСЕ СВЕЧИ ГОРЯТ' : 'ОСТАЛОСЬ ЗАЖЕЧЬ · ' + (4 - exit);
      $('exitCount').textContent = exit + ' / 4';
    }
    if (force || exit !== lastPipsSig) {
      lastPipsSig = exit;
      const pips = $('pips').children;
      for (let i = 0; i < pips.length; i++) pips[i].className = 'pip' + (i < exit ? ' on' : '');
    }
    if (force || player.spare !== lastSpare) {
      lastSpare = player.spare;
      $('spareCount').textContent = '×' + player.spare;
      $('spareTag').classList.toggle('empty', player.spare <= 0);
    }
    $('muteTag').classList.toggle('show', muted);

    // маркер выхода
    const wp = $('waypoint');
    wp.style.left = '334px'; wp.style.top = '466px';
    wp.style.opacity = (screen === 'playing' || screen === 'winning') ? '0.95' : '0';

    // индикатор состояния Плакальщика
    let st = 'idle', label = '';
    if (screen === 'playing' && monsterActive()) {
      const d = dist(player.x, player.y, monster.x, monster.y);
      const mst = monster.state;
      if (mst === 'snuff') { st = 'calm'; label = 'ОН ГАСИТ СВЕЧУ · МОЖНО ДЫШАТЬ'; }
      else if (mst === 'recover') { st = 'calm'; label = 'ОН ПРИХОДИТ В СЕБЯ · МОЖНО ДЫШАТЬ'; }
      else if (mst === 'return') { st = 'calm'; label = 'ОН УХОДИТ К АРКЕ'; }
      else if (d < CFG.breathDist) { st = 'close'; label = 'ОН БЛИЗКО · НЕ ДЫШИ'; }
      else if (mst === 'investigate' || mst === 'search') { st = 'hear'; label = 'ОН СЛЫШИТ ТЕБЯ'; }
      else if (mst === 'wake' || mst === 'seek') { st = 'fire'; label = 'ОН ЧУЕТ ОГОНЬ'; }
    }
    const sig = st + '|' + label;
    if (force || sig !== lastStatusSig) {
      lastStatusSig = sig;
      $('hudStatus').className = st;
      $('statusText').textContent = label;
    }

    // контекстная подсказка у держателя
    const prompt = $('ctxPrompt');
    let ah = null;
    if (screen === 'playing') {
      if (player.action) ah = holderById(player.action.holderId);
      else if (!player.holding) ah = nearestActionable(player.x, player.y, CFG.interactDist);
    }
    if (ah && screen === 'playing') {
      prompt.classList.add('show');
      if (player.action) {
        prompt.classList.add('busy');
        $('ctxText').textContent = player.action.type === 'place' ? 'СТАВИМ СВЕЧУ' : 'ЗАЖИГАЕМ СВЕЧУ';
        $('ctxFill').style.width = (clamp(player.action.t / player.action.dur, 0, 1) * 100).toFixed(1) + '%';
      } else {
        prompt.classList.remove('busy');
        $('ctxText').textContent = ah.hasCandle ? 'ЗАЖЕЧЬ СВЕЧУ' : 'ПОСТАВИТЬ СВЕЧУ';
        $('ctxFill').style.width = '0%';
      }
      prompt.style.left = ah.x + 'px';
      prompt.style.top = (ah.y - 158) + 'px';
    } else {
      prompt.classList.remove('show');
    }
  }

  function updateFx(dt) {
    for (let i = 0; i < holders.length; i++) {
      const h = holders[i];
      if (h.lit) h.litT = Math.min(1, h.litT + dt * 2.8);
      if (h.justLit > 0) h.justLit = Math.max(0, h.justLit - dt * 2);
      if (h.snuffFx > 0) h.snuffFx = Math.max(0, h.snuffFx - dt / 2.6);
    }
    emberT -= dt;
    if (emberT <= 0) {
      emberT = 0.22 + Math.random() * 0.34;
      const lit = [];
      for (let i = 0; i < holders.length; i++) if (holders[i].lit) lit.push(holders[i]);
      if (lit.length) {
        const h = lit[Math.floor(Math.random() * lit.length)];
        const lp = flamePos(h);
        const life = 0.7 + Math.random() * 0.9;
        addParticle({
          type: 'ember', x: lp.x + (Math.random() - 0.5) * 10, y: lp.y - 14 - Math.random() * 10,
          vx: (Math.random() - 0.5) * 22, vy: -22 - Math.random() * 34, life: life, maxLife: life,
          size: 1 + Math.random() * 1.6, seed: Math.random() * 20
        });
      }
    }
  }

  function update(dt) {
    if (toastT > 0) {
      toastT -= dt;
      if (toastT <= 0) $('toast').classList.remove('show');
    }
    if (screen === 'playing') {
      runTime += dt;
      updateFx(dt);
      updatePlayer(dt);
      if (screen === 'playing') updateMonster(dt);
      if (screen === 'playing') { updateClues(dt); checkVictory(); }
      updateParticles(dt);
    } else if (screen === 'caught') {
      caughtT -= dt;
      updateParticles(dt);
      if (caughtT <= 0) setScreen('death');
    } else if (screen === 'winning') {
      winT -= dt;
      winFxT -= dt;
      while (winFxT <= 0) {
        winFxT += 0.055;
        spawnBurst('spark', 236 + Math.random() * 148, 160 + Math.random() * 150, 2, { spMin: 25, spMax: 140, rise: 14, lifeMin: 0.5, lifeMax: 1.5, sizeMin: 1.4, sizeMax: 4.4, spread: 80 });
      }
      updateParticles(dt);
      if (winT <= 0) setScreen('victory');
    } else if (screen === 'death' || screen === 'victory') {
      updateParticles(dt);
    }
    updateHud(false);
  }

  function audioInfo() {
    if (screen === 'playing') {
      const d = dist(player.x, player.y, monster.x, monster.y);
      const close = monsterActive() ? clamp(1 - (d - 50) / 190, 0, 1) : 0;
      return { active: true, close: close, litCount: litCount(), winning: false };
    }
    if (screen === 'winning' || screen === 'victory') return { active: false, close: 0, litCount: 0, winning: true };
    if (screen === 'caught' || screen === 'death' || screen === 'title') return { active: false, close: 0, litCount: 0, winning: false };
    return null;
  }

  let lastNow = 0;
  function frame(now) {
    if (!lastNow) lastNow = now;
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    worldTime += dt;
    update(dt);
    const info = audioInfo();
    if (info) Sound.tick(dt, info);
    drawFrame();
    window.requestAnimationFrame(frame);
  }

  function resize() {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    const left = (window.innerWidth - W * s) / 2;
    const top = (window.innerHeight - H * s) / 2;
    stage.style.transform = 'translate(' + left + 'px,' + top + 'px) scale(' + s + ')';
  }

  /* =====================================================================
     СТАРТ
     ===================================================================== */
  function boot() {
    resetRoom();
    initHudPips();
    buildBackground();
    window.addEventListener('resize', resize);
    resize();
    setScreen('title');
    window.requestAnimationFrame(frame);
  }

  // Небольшой отладочный доступ для автотестов (не влияет на игру).
  window.__candle = {
    get state() {
      return {
        screen: screen, attempts: attempts, runTime: runTime, known: Array.from(known),
        player: { x: player.x, y: player.y, breath: player.breath, holding: player.holding, gasp: player.gasp, spare: player.spare, action: player.action ? { type: player.action.type, t: player.action.t } : null, mode: player.mode, moving: player.moving, facing: player.facing },
        monster: { x: monster.x, y: monster.y, state: monster.state, t: monster.t, targetId: monster.targetId, facing: monster.facing, moving: monster.moving },
        holders: holders.map(function (h) { return { id: h.id, lit: h.lit, hasCandle: h.hasCandle, snuffFx: h.snuffFx, litSeq: h.litSeq }; }),
        clues: clues.map(function (c) { return { id: c.id, alpha: c.alpha, known: known.has(c.id) }; }),
        winStats: winStats, muted: muted
      };
    },
    teleport: function (x, y) { if (screen === 'playing') { player.x = x; player.y = y; } }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
