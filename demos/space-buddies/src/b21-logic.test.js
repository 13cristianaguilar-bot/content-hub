import { resolveConfig } from "./config.js";
import { courseScale, createCourse, groundAt, solidStart } from "./course.js";
import { botWish } from "./bot.js";
import { createRace, paceCollapse, step } from "./sim.js";

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function openRound(seed, planet, plan) {
  const cfg = resolveConfig({ quick: false, seed });
  const course = createCourse(cfg);
  const S = courseScale(false);
  const Z = (z) => z * S;
  const race = createRace(course, cfg, seed);
  race.planetN = planet;
  race.kind = plan.kind || (plan.ship ? "ship" : "gate");
  race.shipRound = !!plan.ship;
  race.crown = plan.crown ? { ...plan.crown, z: Z(plan.crown.z) } : null;
  race.qualifyN = plan.ship ? 0 : plan.qualify;
  race.gate = plan.gate ? { x: 0, z: Z(plan.gate), rx: 5, rz: 1.5, y: plan.gateY || 0.25 } : null;
  race.finishZ = plan.finish == null ? null : Z(plan.finish);
  race.roundSeconds = plan.seconds;
  const startZ = solidStart(course, Z(plan.start), plan.kind === "survival" ? 26 : 3.6);
  const endZ = race.gate ? race.gate.z : startZ + (plan.kind === "survival" ? 28 : 70);
  const span = Math.max(12, endZ - (startZ - 8));
  const tail = cfg.maxSpeed * (planet === 1 && race.kind === "gate" ? 0.72 : 0.7);
  const threat = race.kind === "gate" ? Math.max(span / (span / (cfg.maxSpeed * 0.92) + 6), tail) : 0;
  const pace = paceCollapse(startZ, endZ, plan.seconds, 2, threat);
  race.collapseZ = pace.collapseZ;
  race.collapseStop = pace.collapseStop;
  race.collapseSpeed = pace.collapseSpeed;
  race.cfg.collapseDelay = race.kind === "gate" ? 1.2 : 4;
  const g = groundAt(course, 0, startZ);
  const y = g ? g.y : 0;
  if (race.kind === "survival") {
    let home = null;
    for (const pad of course.floors) {
      if (pad.bridge || pad.zone !== "meadow" || pad.rx < 12) continue;
      const dist = Math.hypot(pad.x, pad.z - startZ);
      if (!home || dist < Math.hypot(home.x, home.z - startZ)) home = pad;
    }
    race.survival = {
      x: home ? home.x : 0,
      z: home ? home.z : startZ + 8,
      y: home ? home.y : y,
      angle: 0.4,
      len: 7.2,
      speed: 0.7,
      baseSpeed: 0.7,
      nextDrop: 8,
      grace: 8,
      homeX: home ? home.x : 0,
      homeZ: home ? home.z : startZ + 8,
      homeR: home ? Math.min(11, home.rx * 0.42) : 8,
    };
  }
  race.racers.forEach((r, i) => {
    r.eliminated = false;
    r.qualified = false;
    r.seated = false;
    r.useAI = i !== 0;
    if (race.kind === "survival") {
      const ring = Math.min(4.6, race.survival.homeR * 0.55);
      const ang = (i / race.racers.length) * Math.PI * 2;
      r.pos.x = race.survival.homeX + Math.cos(ang) * ring;
      r.pos.z = race.survival.homeZ + Math.sin(ang) * ring;
    } else {
      r.pos.x = ((i % 5) - 2) * 1.7;
      r.pos.z = startZ + Math.floor(i / 5) * 1.2;
    }
    const foot = groundAt(course, r.pos.x, r.pos.z);
    r.pos.y = foot ? foot.y : y;
    r.vel.x = 0;
    r.vel.y = 0;
    r.vel.z = 0;
    r.lastSafe = { x: r.pos.x, y: r.pos.y, z: r.pos.z };
    r.wp = 0;
  });
  race.phase = "race";
  race.time = 0;
  race.qualCount = 0;
  return race;
}

function runPlayer(race, mode, limit, marks) {
  const dt = 1 / 45;
  let steps = 0;
  const max = limit * 45;
  const seen = new Set();
  while ((race.phase === "race" || race.phase === "countdown") && steps < max) {
    const wish = botWish(race, mode);
    step(race, dt, wish);
    if (marks) {
      for (const t of marks) {
        if (!seen.has(t) && race.time >= t) {
          seen.add(t);
          race.qualMarks = race.qualMarks || {};
          race.qualMarks[t] = race.qualCount;
        }
      }
    }
    if (race.events.length > 40) race.events.splice(0, race.events.length - 20);
    steps++;
  }
  return race;
}

const round1 = { qualify: 12, seconds: 72, start: 22, finish: 158, gate: 158, gateY: 0.25 };
let steerWins = 0;
let holdFails = 0;
const twelfth = [];
function reportPace(label, race) {
  const times = race.qualTimes || [];
  const marks = race.qualMarks || {};
  console.log(label, "player", race.player.qualified ? "in" : "out", "n", times.length, "q1", times[0] == null ? "-" : times[0].toFixed(2), "q12", times[11] == null ? "-" : times[11].toFixed(2), "at10", marks[10] || 0, "at20", marks[20] || 0, "at30", marks[30] || 0);
  return times[11] == null ? null : times[11];
}
for (const seed of [1, 2, 3, 4, 5, 7]) {
  const steered = runPlayer(openRound(seed, 1, round1), "steer", 72, [10, 20, 30]);
  const crossed = reportPace("steer seed " + seed, steered);
  if (seed !== 7 && steered.player.qualified) steerWins++;
  if (seed !== 7) twelfth.push(crossed);
  const held = runPlayer(openRound(seed, 1, round1), "hold", 72, [10, 20, 30]);
  reportPace("hold seed " + seed, held);
  if (seed !== 7 && !held.player.qualified) holdFails++;
}
assert(steerWins >= 4, "a steering bot should qualify planet 1 round 1 on at least 4 of 5 seeds, got " + steerWins);
assert(holdFails >= 1, "a jump-only straight hold should still miss at least 1 of 5");
for (const t of twelfth) {
  assert(t != null, "planet 1 round 1 did not get a 12th qualifier: " + twelfth.map((n) => (n == null ? "-" : n.toFixed(1))).join(","));
}

const survival = { kind: "survival", qualify: 8, seconds: 50, start: 22 };
let early = 0;
let bare = 0;
let untagged = 0;
let tagged = 0;
for (let seed = 1; seed <= 5; seed++) {
  const race = runPlayer(openRound(seed, 3, survival), "follow", 50);
  const causes = race.fallCauses || [];
  for (const item of causes) {
    if (!item.bot) continue;
    if (item.t < 8) early++;
    if (item.cause !== "sweeper" && item.cause !== "tile" && item.cause !== "bump") untagged++;
    else tagged++;
  }
  const aiBare = causes.filter((c) => c.bot && c.cause !== "sweeper" && c.cause !== "tile" && c.cause !== "bump").length;
  bare += aiBare;
  console.log("survival", seed, "early", causes.filter((c) => c.bot && c.t < 8).length, "causes", causes.filter((c) => c.bot).map((c) => c.cause).join(",") || "none", "aiBare", aiBare);
}
assert(early === 0, "survival eliminated bots in the first 8 seconds: " + early);
assert(untagged === 0, "a bot elimination had no sweeper, tile, or bump cause");
assert(bare === 0, "survival still has bare AI walk-offs: " + bare);

const walk = openRound(3, 3, survival);
walk.player.pos.x = walk.survival.homeX + 40;
walk.player.pos.z = walk.survival.homeZ;
walk.player.pos.y = 1;
walk.player.grounded = false;
walk.player.vel.y = -6;
walk.player.hitCause = "";
let walkSteps = 0;
while (!walk.player.eliminated && walkSteps < 45 * 4) {
  step(walk, 1 / 45, { x: 1, z: 0, jump: false, dive: false });
  walkSteps++;
}
assert(walk.player.eliminated, "a player who walks off survival was not eliminated");
assert(walk.player.pos.y > -40, "a player who walks off was left falling, y " + walk.player.pos.y.toFixed(1));

const stood = openRound(3, 3, survival);
const foot = groundAt(stood.course, stood.survival.homeX, stood.survival.homeZ);
stood.player.pos.x = stood.survival.homeX;
stood.player.pos.z = stood.survival.homeZ;
stood.player.pos.y = foot ? foot.y : 0;
stood.player.grounded = true;
stood.player.hitCause = "bump";
stood.player.hazardAt = stood.time;
stood.player.vel.x = 0;
stood.player.vel.y = 0;
stood.player.vel.z = 0;
for (let i = 0; i < 45 * 2; i++) step(stood, 1 / 45, { x: 0, z: 0, jump: false, dive: false });
assert(!stood.player.eliminated, "a bump that left the player standing eliminated them");
console.log("b21 logic ok", "steer", steerWins, "holdFails", holdFails, "twelfth", twelfth.map((n) => (n == null ? "-" : n.toFixed(1))).join(","), "tagged", tagged);
