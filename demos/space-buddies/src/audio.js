import { Howl, Howler } from "howler";
import { loadAudioPrefs, normalizePrefs, saveAudioPrefs } from "./audio-prefs.js";

const BASE = "assets/audio/";

function src(name, extra) {
  const files = [BASE + name + ".ogg", BASE + name + ".mp3"];
  if (extra) files.splice(1, 0, BASE + name + extra);
  return files;
}

const SFX = {
  jump: ["sfx_jump_v2", 0.75],
  land: ["sfx_land_v2", 0.7],
  dive: ["sfx_dive", 0.8],
  hit: ["sfx_hit", 0.8],
  collect: ["sfx_collect", 0.75],
  qualify: ["sfx_qualify", 0.85],
  count3: ["sfx_countdown_3", 0.8],
  count2: ["sfx_countdown_2", 0.8],
  count1: ["sfx_countdown_1", 0.8],
  go: ["sfx_countdown_go_v2", 0.88],
  launch: ["sfx_ship_launch_v2", 0.8],
  tap: ["ui_tap_v2", 0.55],
  back: ["ui_back", 0.55],
  confirm: ["ui_confirm_v2", 0.62],
  eliminated: ["sfx_eliminated", 0.8],
  crumble: ["sfx_tile_crumble", 0.72],
  seat: ["sfx_seat_filled", 0.75],
  last: ["sfx_last_seat_alert", 0.8],
  crack: ["sfx_ground_crack", 0.75],
  escaped: ["jingle_escaped", 0.85],
  checkpoint: ["sfx_checkpoint", 0.7],
  tick: ["sfx_timer_warning", 0.6],
  tickFinal: ["sfx_timer_warning_final", 0.7],
  pauseOpen: ["ui_pause_open", 0.55],
  pauseClose: ["ui_pause_close", 0.55],
  tutorPrompt: ["ui_tutor_prompt", 0.5],
  tutorDone: ["ui_tutor_done", 0.5],
  fall: ["sfx_fall_whistle", 0.7],
  respawn: ["sfx_respawn_pop", 0.65],
  crownGrab: ["sfx_crown_grab", 0.8],
  crownLost: ["sfx_crown_lost", 0.75],
  crownTick: ["sfx_crown_hold_tick", 0.45],
  hitSoft: ["sfx_hit_soft", 0.4],
};

const DUCK = { qualify: true, go: true, launch: true, eliminated: true, escaped: true };
const MUSIC_VOL = 0.35;
const BED_VOL = 0.22;

export function createAudio() {
  const prefs = loadAudioPrefs(window.localStorage || { getItem() { return null; }, setItem() {} });
  const cues = {};
  Object.keys(SFX).forEach((key) => {
    const [name, volume] = SFX[key];
    cues[key] = new Howl({ src: src(name), volume, preload: true });
  });
  const music = new Howl({
    src: src("music_race_loop", ".m4a"),
    loop: true,
    volume: MUSIC_VOL,
    html5: false,
    preload: true,
  });
  const bed = new Howl({
    src: src("amb_planet_bed_loop"),
    loop: true,
    volume: BED_VOL,
    html5: false,
    preload: true,
  });
  const rumble = new Howl({
    src: src("amb_collapse_rumble_loop"),
    loop: true,
    volume: 0,
    html5: false,
    preload: true,
  });
  const last = {};
  let unlocked = false;
  let raceOn = false;
  let held = false;
  let duckTimer = 0;
  let bedLive = false;
  let musicLive = false;
  let rumbleLive = false;
  let rumbleVol = 0;

  function ensureLoop(howl, live) {
    if (live.on) return;
    howl.stop();
    howl.play();
    live.on = true;
  }
  const bedFlag = { on: false };
  const musicFlag = { on: false };
  const rumbleFlag = { on: false };
  function ensureBed() {
    ensureLoop(bed, bedFlag);
    bedLive = bedFlag.on;
  }
  function ensureMusic() {
    ensureLoop(music, musicFlag);
    musicLive = musicFlag.on;
  }
  function ensureRumble() {
    ensureLoop(rumble, rumbleFlag);
    rumbleLive = rumbleFlag.on;
  }
  function stopLoop(howl, flag) {
    howl.stop();
    flag.on = false;
  }

  function apply() {
    const hearMusic = !prefs.muted && prefs.music;
    const hearSfx = !prefs.muted && prefs.sfx;
    music.mute(!hearMusic);
    bed.mute(!hearMusic);
    rumble.mute(!hearMusic);
    Object.keys(cues).forEach((key) => cues[key].mute(!hearSfx));
    if (window.SBUI) window.SBUI.setHapticsMuted(!prefs.haptics);
  }

  function persist(patch) {
    Object.assign(prefs, normalizePrefs(Object.assign({}, prefs, patch)));
    saveAudioPrefs(window.localStorage, prefs);
    apply();
  }

  function resumeCtx() {
    const ctx = Howler.ctx;
    if (ctx && ctx.state === "suspended") ctx.resume();
  }

  function unlock() {
    unlocked = true;
    if (!held) {
      if (raceOn) ensureMusic();
      else ensureBed();
    }
    resumeCtx();
  }

  function startBeds() {
    if (raceOn || held) return;
    if (unlocked) ensureBed();
    resumeCtx();
  }

  function syncPhase(phase) {
    const racing = phase === "race" || phase === "launch";
    if (racing === raceOn) return;
    raceOn = racing;
    if (held || !unlocked) return;
    if (racing) {
      stopLoop(bed, bedFlag);
      bedLive = false;
      ensureMusic();
      music.volume(MUSIC_VOL);
    } else {
      stopLoop(music, musicFlag);
      musicLive = false;
      stopLoop(rumble, rumbleFlag);
      rumbleLive = false;
      ensureBed();
    }
  }

  function setHeld(on) {
    held = !!on;
    if (held) {
      stopLoop(music, musicFlag);
      stopLoop(bed, bedFlag);
      stopLoop(rumble, rumbleFlag);
      musicLive = false;
      bedLive = false;
      rumbleLive = false;
      return;
    }
    if (!unlocked) return;
    if (raceOn) {
      ensureMusic();
      music.volume(MUSIC_VOL);
      if (rumbleVol > 0.02) ensureRumble();
    } else ensureBed();
  }

  function setRumble(value) {
    rumbleVol = Math.max(0, Math.min(0.3, value || 0));
    rumble.volume(rumbleVol);
    if (!unlocked || held || !raceOn) return;
    if (rumbleVol > 0.02) ensureRumble();
    else {
      stopLoop(rumble, rumbleFlag);
      rumbleLive = false;
    }
  }

  function play(name, gap = 0.05, gain = 1, rate = 1) {
    const cue = cues[name];
    if (!cue) return;
    const now = Howler.ctx ? Howler.ctx.currentTime : performance.now() / 1000;
    if (last[name] && now - last[name] < gap) return;
    last[name] = now;
    const base = (SFX[name] && SFX[name][1]) || 0.8;
    cue.volume(base * Math.max(0, Math.min(1, gain)));
    if (cue.rate) cue.rate(Math.max(0.5, Math.min(1.5, rate)));
    cue.play();
    if (DUCK[name] && prefs.music && !prefs.muted) {
      music.fade(music.volume() || MUSIC_VOL, 0.12, 120);
      clearTimeout(duckTimer);
      duckTimer = setTimeout(() => {
        if (!prefs.muted && prefs.music) music.fade(0.12, MUSIC_VOL, 280);
      }, 700);
    }
  }

  function load() {
    const all = [music, bed, rumble].concat(Object.keys(cues).map((key) => cues[key]));
    return Promise.all(all.map((howl) => new Promise((resolve) => {
      if (howl.state() === "loaded") resolve();
      else {
        howl.once("load", () => resolve());
        howl.once("loaderror", () => resolve());
      }
    })));
  }

  apply();

  return {
    load,
    unlock,
    startBeds,
    syncPhase,
    setHeld,
    setRumble,
    play,
    duckFor(ms) {
      if (!(prefs.music && !prefs.muted)) return;
      music.fade(music.volume() || MUSIC_VOL, 0.08, 80);
      clearTimeout(duckTimer);
      duckTimer = setTimeout(() => {
        if (!prefs.muted && prefs.music) music.fade(0.08, MUSIC_VOL, 360);
      }, ms || 1600);
    },
    setMuted(on) { persist({ muted: !!on }); },
    setMusic(on) { persist({ music: !!on }); },
    setSfx(on) { persist({ sfx: !!on }); },
    setHaptics(on) { persist({ haptics: !!on }); },
    prefs() { return Object.assign({}, prefs); },
    setZone() {},
    get ctx() { return Howler.ctx || null; },
    get muted() { return prefs.muted; },
    get playing() { return music.playing() || bed.playing(); },
    get musicOn() { return musicLive || music.playing(); },
    get bedOn() { return bedLive || bed.playing(); },
    get rumbleOn() { return rumbleLive || rumble.playing(); },
    bedInstances() {
      const sounds = bed._sounds || [];
      let n = 0;
      for (let i = 0; i < sounds.length; i++) {
        const sound = sounds[i];
        if (sound && sound._paused === false && sound._ended === false) n++;
      }
      return n;
    },
  };
}
