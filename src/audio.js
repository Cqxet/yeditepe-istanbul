import { RADIO_STATIONS } from './config.js';

export function createAudioSystem(settings) {
  let ctx = null;
  let masterGain = null;
  let carGain = null;
  let cityGain = null;
  let sfxGain = null;
  let radioSynthGain = null;

  let engOsc1 = null;
  let engOsc2 = null;
  let engFilter = null;
  let skidGain = null;
  let ambientGain = null;
  let hornGain = null;
  let hornOsc1 = null;
  let hornOsc2 = null;

  let initialized = false;
  let stationIndex = 1; // Varsayılan: Yedi Tepe FM (97.7)
  let radioEl = null;
  let radioActive = false;
  let synthTimer = null;
  let synthStep = 0;
  let liveStreamWorking = false;

  const SCALES = {
    lofi: [220, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25],       // A minor pentatonic
    anatolian: [220, 233.08, 277.18, 293.66, 329.63, 349.23, 440.0],  // Hicaz makamı!
    jazz: [261.63, 293.66, 311.13, 392.0, 440.0, 466.16, 523.25],     // C Dorian/Jazz
    indie: [246.94, 293.66, 329.63, 369.99, 440.0, 493.88],
    pop: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25],
    turkpop: [220, 246.94, 261.63, 329.63, 349.23, 415.3],
    classical: [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88],
  };

  function ensureContext() {
    if (initialized) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    initialized = true;

    masterGain = ctx.createGain();
    carGain = ctx.createGain();
    cityGain = ctx.createGain();
    sfxGain = ctx.createGain();
    radioSynthGain = ctx.createGain();

    carGain.connect(masterGain);
    cityGain.connect(masterGain);
    sfxGain.connect(masterGain);
    radioSynthGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 1) Motor sesi (çift harmonik + alçak geçiren filtre)
    engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 180;
    engFilter.Q.value = 2.5;
    engFilter.connect(carGain);

    const engSubGain = ctx.createGain();
    engSubGain.gain.value = 0.08;
    engSubGain.connect(engFilter);

    engOsc1 = ctx.createOscillator();
    engOsc1.type = 'sawtooth';
    engOsc1.frequency.value = 52;
    engOsc1.connect(engSubGain);
    engOsc1.start();

    engOsc2 = ctx.createOscillator();
    engOsc2.type = 'triangle';
    engOsc2.frequency.value = 104;
    engOsc2.connect(engSubGain);
    engOsc2.start();

    // 2) Beyaz gürültü tamponu (lastik kayması + Boğaz rüzgârı)
    const nBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = nBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Lastik kayma sesi
    const skidSrc = ctx.createBufferSource();
    skidSrc.buffer = nBuf;
    skidSrc.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1350;
    skidFilter.Q.value = 4.2;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(skidFilter);
    skidFilter.connect(skidGain);
    skidGain.connect(carGain);
    skidSrc.start();

    // Şehir / Boğaz ambiyansı
    const ambSrc = ctx.createBufferSource();
    ambSrc.buffer = nBuf;
    ambSrc.loop = true;
    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 340;
    ambientGain = ctx.createGain();
    ambientGain.gain.value = 0.032;
    ambSrc.connect(ambFilter);
    ambFilter.connect(ambientGain);
    ambientGain.connect(cityGain);
    ambSrc.start();

    // 3) Çift tonlu İstanbul taksi kornası
    hornGain = ctx.createGain();
    hornGain.gain.value = 0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1600;
    hornGain.connect(hornFilter);
    hornFilter.connect(sfxGain);

    hornOsc1 = ctx.createOscillator();
    hornOsc1.type = 'sawtooth';
    hornOsc1.frequency.value = 415;
    hornOsc1.connect(hornGain);
    hornOsc1.start();

    hornOsc2 = ctx.createOscillator();
    hornOsc2.type = 'sawtooth';
    hornOsc2.frequency.value = 523;
    hornOsc2.connect(hornGain);
    hornOsc2.start();

    applyVolumes();
  }

  function applyVolumes() {
    if (masterGain) masterGain.gain.value = settings.masterVol;
    if (carGain) carGain.gain.value = settings.carVol;
    if (cityGain) cityGain.gain.value = settings.cityVol;
    if (sfxGain) sfxGain.gain.value = settings.sfxVol;
    if (radioSynthGain) radioSynthGain.gain.value = radioActive && !liveStreamWorking ? settings.radioVol * 0.22 : 0;
    if (radioEl) radioEl.volume = Math.max(0, Math.min(1, settings.masterVol * settings.radioVol));
  }

  function stopLiveAudio() {
    liveStreamWorking = false;
    if (radioEl) {
      try { radioEl.pause(); radioEl.src = ''; } catch {}
      radioEl = null;
    }
  }

  function stopSynth() {
    if (synthTimer) { clearInterval(synthTimer); synthTimer = null; }
  }

  function playSynthNote(freq, dur, type = 'triangle', vol = 0.22) {
    if (!ctx || !radioSynthGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1100;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(f);
    f.connect(g);
    g.connect(radioSynthGain);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  function startSynthRadio(style) {
    stopSynth();
    if (!style) return;
    const scale = SCALES[style] || SCALES.lofi;
    const tempoMs = style === 'jazz' ? 460 : style === 'anatolian' ? 420 : style === 'pop' ? 320 : 500;
    synthStep = 0;
    synthTimer = setInterval(() => {
      if (!radioActive || liveStreamWorking || !ctx || ctx.state !== 'running') return;
      const root = scale[synthStep % 4 === 0 ? 0 : synthStep % 4 === 2 ? 3 : 2];
      // Sıcak bas akoru
      if (synthStep % 2 === 0) playSynthNote(root * 0.5, tempoMs * 0.0018, 'sine', 0.34);
      // Melodik nota
      if (synthStep % 2 === 0 || Math.random() < 0.65) {
        const note = scale[Math.floor(Math.random() * scale.length)];
        playSynthNote(note, tempoMs * 0.0014, style === 'anatolian' ? 'triangle' : 'sine', 0.16);
      }
      // Hafif akor pedi
      if (synthStep % 4 === 0) {
        playSynthNote(scale[2], tempoMs * 0.0032, 'triangle', 0.09);
        playSynthNote(scale[4 % scale.length], tempoMs * 0.0032, 'sine', 0.08);
      }
      synthStep++;
    }, tempoMs);
  }

  function tuneStation(index) {
    stationIndex = ((index % RADIO_STATIONS.length) + RADIO_STATIONS.length) % RADIO_STATIONS.length;
    const st = RADIO_STATIONS[stationIndex];
    stopLiveAudio();
    stopSynth();
    if (st.id === 'off' || !radioActive) {
      applyVolumes();
      return st;
    }
    ensureContext();
    // Sentez yedeğini hemen hazırla (stream gelirse otomatik susar)
    if (st.synth) startSynthRadio(st.synth);

    // Canlı yayın URL'lerini sırayla dene (MP3/AAC destekli olanlar doğrudan çalar)
    const directUrls = (st.urls || []).filter((u) => !u.endsWith('.m3u8'));
    if (directUrls.length) {
      const a = new Audio();
      a.crossOrigin = 'anonymous';
      a.volume = Math.max(0, Math.min(1, settings.masterVol * settings.radioVol));
      a.src = directUrls[0];
      radioEl = a;
      a.addEventListener('playing', () => {
        if (radioEl === a) {
          liveStreamWorking = true;
          applyVolumes();
        }
      });
      a.addEventListener('error', () => {
        if (radioEl === a) {
          liveStreamWorking = false;
          applyVolumes();
        }
      });
      a.play().catch(() => {
        liveStreamWorking = false;
        applyVolumes();
      });
    }
    applyVolumes();
    return st;
  }

  function setRadioActive(active) {
    if (radioActive === active) return;
    radioActive = active;
    if (active) tuneStation(stationIndex);
    else {
      stopLiveAudio();
      stopSynth();
      applyVolumes();
    }
  }

  function playTramBell() {
    ensureContext();
    if (!ctx || !sfxGain) return;
    for (let k = 0; k < 2; k++) {
      const t = ctx.currentTime + k * 0.17;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.58);
    }
  }

  function playFootstep() {
    if (!ctx || !sfxGain || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115 + Math.random() * 25, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.06);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  function playDoorClick() {
    ensureContext();
    if (!ctx || !sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.11);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  function setHorn(on) {
    if (!ctx || !hornGain) return;
    hornGain.gain.setTargetAtTime(on ? 0.14 : 0, ctx.currentTime, 0.02);
  }

  function updateEngine(inCar, speed, throttle, skidding, rpm, ev) {
    if (!ctx || !engOsc1) return;
    const now = ctx.currentTime;
    if (!inCar) {
      engFilter.frequency.setTargetAtTime(50, now, 0.15);
      carGain.gain.setTargetAtTime(0, now, 0.12);
      skidGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    carGain.gain.setTargetAtTime(settings.carVol, now, 0.1);
    const absS = Math.abs(speed);
    const rpmNorm = rpm ?? Math.min(1, absS / 40);
    const baseHz = ev ? 120 + absS * 9 : 34 + rpmNorm * 128 + (throttle ? 6 : 0);
    engOsc1.frequency.setTargetAtTime(baseHz, now, 0.06);
    engOsc2.frequency.setTargetAtTime(baseHz * 2.01, now, 0.06);
    engFilter.frequency.setTargetAtTime(160 + rpmNorm * 420 + (throttle ? 180 : 0), now, 0.08);
    skidGain.gain.setTargetAtTime(skidding && absS > 5 ? Math.min(0.14, absS * 0.008) : 0, now, 0.05);
  }

  return {
    unlock: ensureContext,
    applyVolumes,
    tuneStation,
    nextStation: () => tuneStation(stationIndex + 1),
    prevStation: () => tuneStation(stationIndex - 1),
    getStation: () => RADIO_STATIONS[stationIndex],
    getStationIndex: () => stationIndex,
    setRadioActive,
    isLiveStream: () => liveStreamWorking,
    updateEngine,
    setHorn,
    playTramBell,
    playFootstep,
    playDoorClick,
  };
}
