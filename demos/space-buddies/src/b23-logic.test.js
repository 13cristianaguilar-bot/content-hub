import { resolveConfig } from "./config.js";
import { courseScale, createCourse, groundAt, gridSlot, solidStart } from "./course.js";
import { botWish } from "./bot.js";
import { createRace, paceCollapse, step } from "./sim.js";

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function place(race, startZ) {
  race.racers.forEach((r, i) => {
    r.eliminated = false;
    r.qualified = false;
    r.seated = false;
    const slot = gridSlot(i, startZ);
    r.pos.x = slot.x;
    r.pos.z = slot.z;
    const foot = groundAt(race.course, r.pos.x, r.pos.z);
    r.pos.y = foot ? foot.y : 0;
    r.vel.x = r.vel.y = r.vel.z = 0;
    r.grounded = true;
    r.crownT = 0;
    r.lastSafe = { x: r.pos.x, y: r.pos.y, z: r.pos.z };
    r.firmSafe = { x: r.pos.x, y: r.pos.y, z: r.pos.z };
    r.wp = 0;
    const route = (race.course.routes && race.course.routes[r.routeId]) || race.course.waypoints || [];
    while (r.wp < route.length - 1 && route[r.wp].z < r.pos.z - 4) r.wp++;
  });
}

function openGate(seed, planet, plan) {
  const cfg = resolveConfig({ quick: false, seed });
  const course = createCourse(cfg);
  const S = courseScale(false);
  const Z = (z) => z * S;
  const race = createRace(course, cfg, seed);
  race.planetN = planet;
  race.kind = "gate";
  race.qualifyN = plan.qualify;
  race.gate = { x: 0, z: Z(plan.gate), rx: plan.rx || 5, rz: 1.5, y: plan.gateY || 0 };
  race.finishZ = Z(plan.gate);
  race.roundSeconds = plan.seconds;
  const startZ = solidStart(course, Z(plan.start), 3.6);
  race.heatStart = startZ;
  race.paceLeaders = true;
  const endZ = race.gate.z;
  const span = Math.max(12, endZ - (startZ - 8));
  const tail = cfg.maxSpeed * (planet === 1 ? 0.72 : 0.7);
  const threat = Math.max(span / (span / (cfg.maxSpeed * 0.92) + 6), tail);
  const pace = paceCollapse(startZ, endZ, plan.seconds, 2, threat);
  race.collapseZ = pace.collapseZ;
  race.collapseStop = pace.collapseStop;
  race.collapseSpeed = pace.collapseSpeed;
  const room = Math.max(8, race.collapseStop - race.collapseZ);
  race.collapseSpeed = Math.min(race.collapseSpeed, Math.max(1.4, room / (plan.seconds * 0.78)));
  race.cfg.collapseDelay = 1.2;
  place(race, startZ);
  race.phase = "race";
  race.time = 0;
  return race;
}

function dropPlayer(race, z) {
  const p = race.player;
  p.pos.x = 0.2;
  p.pos.z = z;
  p.pos.y = -20;
  p.vel.x = 0;
  p.vel.y = -8;
  p.vel.z = 0;
  p.grounded = false;
  p.sliding = 0;
  p.diving = false;
  p.eliminated = false;
  p.respawnAt = null;
  p.voidTries = 0;
  const near = groundAt(race.course, 0.2, z) || groundAt(race.course, 0.2, z - 8);
  if (near && (near.pz || near.z) <= z + 0.3) {
    p.lastSafe = { x: near.px || 0.2, y: near.y, z: Math.min(z, near.pz || near.z) };
    p.firmSafe = { ...p.lastSafe };
  }
  const t0 = race.time;
  let stood = null;
  for (let i = 0; i < 180; i++) {
    step(race, 1 / 60, { x: 0, z: 0, jump: false, dive: false, grab: false, holdJump: false });
    if (stood == null && p.grounded && p.pos.y > -2) stood = race.time - t0;
    if (stood != null && race.time - t0 > stood + 0.35) break;
  }
  return {
    fall: z,
    x: +p.pos.x.toFixed(1),
    y: +p.pos.y.toFixed(1),
    z: +p.pos.z.toFixed(1),
    collapse: +race.collapseZ.toFixed(1),
    dt: stood == null ? null : +stood.toFixed(2),
    grounded: !!p.grounded && p.pos.y > -2,
  };
}

const finals = { ship: false, start: 170, seconds: 64, gate: 360, gateY: 8, qualify: 8 };
const respawns = [];
for (const seed of [4, 7, 11]) {
  for (const kind of ["final", "crown"]) {
    for (const z of kind === "final" ? [300, 360, 420, 480, 540] : [300, 320, 340, 380, 430]) {
      const cfg = resolveConfig({ quick: false, seed });
      const course = createCourse(cfg);
      const S = courseScale(false);
      const race = createRace(course, cfg, seed);
      race.planetN = kind === "crown" ? 3 : 1;
      race.kind = kind === "crown" ? "crown" : "gate";
      race.roundSeconds = 64;
      const startZ = solidStart(course, 170 * S, 3.6);
      const pace = paceCollapse(startZ, startZ + 80, 64, 4, 0);
      race.collapseZ = Math.min(pace.collapseZ, z - 30);
      race.collapseStop = pace.collapseStop;
      race.collapseSpeed = 0.4;
      race.phase = "race";
      race.time = 8;
      if (kind === "crown") {
        const cz = 190 * S;
        race.crown = { x: 0, y: 4.7, z: cz, r: 2.2, arena: 16, homeX: 0, homeZ: cz, homeY: 4.7, px: 0, pz: cz, py: 4.7, holder: -1, need: 4.6 };
      }
      place(race, startZ);
      const row = dropPlayer(race, z);
      const behind = groundAt(course, 0.2, z - 6);
      respawns.push({ seed, kind, ...row, floorBehind: !!behind });
      assert(row.grounded && row.dt != null && row.dt <= 3, "drop not grounded " + JSON.stringify(row));
      assert(row.z > race.collapseZ + 4, "drop behind collapse " + JSON.stringify(row));
      if (behind) assert(row.z <= z + 0.35, "drop skipped ahead " + JSON.stringify(row));
    }
  }
}
console.log("respawn rows", respawns.length);
for (const row of respawns.filter((r) => r.seed === 7)) {
  console.log(row.kind, "fall", row.fall, "got", row.z, "collapse", row.collapse, "stand", row.dt, "behind", row.floorBehind);
}

function openCrown(seed) {
  const cfg = resolveConfig({ quick: false, seed });
  const course = createCourse(cfg);
  const S = courseScale(false);
  const race = createRace(course, cfg, seed);
  race.planetN = 3;
  race.kind = "crown";
  race.qualifyN = 8;
  race.roundSeconds = 56;
  const cz = 190 * S;
  race.crown = { x: 0, y: 4.7, z: cz, r: 2.2, arena: 16, homeX: 0, homeZ: cz, homeY: 4.7, px: 0, pz: cz, py: 4.7, holder: -1, need: 4.6, steals: 0 };
  const startZ = solidStart(course, 176 * S, 3.6);
  const pace = paceCollapse(startZ, startZ + 28, 56, 4, 0);
  race.collapseZ = pace.collapseZ;
  race.collapseStop = pace.collapseStop;
  race.collapseSpeed = pace.collapseSpeed;
  race.cfg.collapseDelay = 4;
  place(race, startZ);
  race.phase = "race";
  race.time = 0;
  return race;
}

function playCrown(seed, mode) {
  const race = openCrown(seed);
  let maxG = 0;
  const dt = 1 / 60;
  for (let n = 0; n < 56 * 60 && race.phase === "race"; n++) {
    step(race, dt, botWish(race, mode));
    if ((race.crownGainers || 0) > maxG) maxG = race.crownGainers;
    if (race.events.length > 24) race.events.splice(0, race.events.length - 8);
  }
  const times = race.qualTimes || [];
  const qualified = race.racers.filter((r) => r.qualified).map((r) => r.id);
  return {
    seed,
    mode,
    t: +race.time.toFixed(1),
    player: !!race.player.qualified,
    steals: race.crown.steals || 0,
    maxG,
    n: race.qualCount,
    q1: times[0] == null ? null : +times[0].toFixed(1),
    q8: times[7] == null ? null : +times[7].toFixed(1),
    qualified,
  };
}

const crowns = [];
let followWins = 0;
let holdWins = 0;
for (const seed of [4, 7, 11]) {
  const follow = playCrown(seed, "follow");
  const hold = playCrown(seed, "hold");
  crowns.push(follow, hold);
  if (follow.player) followWins++;
  if (hold.player) holdWins++;
  assert(follow.maxG <= 1 && hold.maxG <= 1, "more than one racer gained the crown " + JSON.stringify(follow));
  assert(follow.steals >= 3, "not enough steals " + JSON.stringify(follow));
  assert(follow.n === 8, "crown did not fill 8 " + JSON.stringify(follow));
  assert(follow.q8 != null && follow.q8 >= 35, "8th crown qualifier before 35s " + JSON.stringify(follow));
  assert(follow.qualified.length === 8, "qualified set is not 8 " + JSON.stringify(follow));
  const alive = new Set(follow.qualified);
  assert(alive.size === 8, "chained final would not start with 8");
  console.log("crown", JSON.stringify(follow), JSON.stringify(hold));
  console.log("chain seed", seed, "crown q", follow.n + "/8", "steals", follow.steals, "gainMax", follow.maxG, "q1", follow.q1, "q8", follow.q8, "finalAlive", alive.size);
}
assert(followWins >= 2, "follow bot qualified " + followWins + " of 3");
assert(holdWins === 0, "hold-forward qualified " + holdWins);

const heats = [
  { name: "R2", planet: 1, qualify: 8, seconds: 52, start: 148, gate: 236, gateY: 5.2 },
  { name: "SKY", planet: 2, qualify: 12, seconds: 72, start: 176, gate: 264, gateY: 3.3, rx: 12 },
  { name: "CLIMB", planet: 2, qualify: 8, seconds: 42, start: 300, gate: 356, gateY: 8, rx: 4.5 },
];
let steerWins = { R2: 0, SKY: 0, CLIMB: 0 };
let stillFails = { R2: 0, SKY: 0, CLIMB: 0 };
for (const plan of heats) {
  for (const seed of [1, 2, 4, 7, 11]) {
    const race = openGate(seed, plan.planet, plan);
    const collapse0 = race.collapseZ;
    const dt = 1 / 45;
    for (let n = 0; n < plan.seconds * 45 && race.phase === "race"; n++) {
      step(race, dt, botWish(race, "steer"));
      if (race.events.length > 30) race.events.splice(0, 12);
    }
    const times = race.qualTimes || [];
    const last = times[plan.qualify - 1];
    if (race.player.qualified) steerWins[plan.name]++;
    assert(race.collapseZ > collapse0 + 1, plan.name + " collapse did not move");
    console.log(plan.name, "s" + seed, "player", race.player.qualified ? "Y" : "N", "n", times.length, "last", last == null ? "-" : last.toFixed(1), "half", plan.seconds * 0.5);
    assert(last != null && last >= plan.seconds * 0.5, plan.name + " last qualifier early " + (last == null ? "missing" : last.toFixed(1)));
    const stood = openGate(seed, plan.planet, plan);
    for (let n = 0; n < plan.seconds * 45 && stood.phase === "race"; n++) {
      step(stood, dt, { x: 0, z: 0, jump: false, dive: false, grab: false, holdJump: false });
      if (stood.events.length > 30) stood.events.splice(0, 12);
    }
    if (!stood.player.qualified) stillFails[plan.name]++;
  }
}
for (const name of Object.keys(steerWins)) assert(steerWins[name] >= 4, name + " steer qualified " + steerWins[name] + " of 5");
for (const name of Object.keys(stillFails)) assert(stillFails[name] === 5, name + " standing player qualified on " + (5 - stillFails[name]) + " seeds");
console.log("b23 logic ok");
