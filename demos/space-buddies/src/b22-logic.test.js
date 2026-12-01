import { resolveConfig } from "./config.js";
import { courseScale, createCourse, groundAt, solidStart } from "./course.js";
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
  race.crown = plan.crown ? { x: 0, y: plan.crown.y, z: Z(plan.crown.z), r: plan.crown.r } : null;
  race.qualifyN = plan.ship ? 0 : (plan.qualify || 0);
  race.roundSeconds = plan.seconds;
  const startZ = solidStart(course, Z(plan.start), 3.6);
  const endZ = plan.ship ? course.ship.z - 12 : startZ + 70;
  const pace = paceCollapse(startZ, endZ, plan.seconds, 2, 0);
  race.collapseZ = pace.collapseZ;
  race.collapseStop = pace.collapseStop;
  race.collapseSpeed = pace.collapseSpeed;
  race.phase = "race";
  race.time = 12;
  return race;
}

function dropAt(race, z, collapseZ) {
  const p = race.player;
  race.collapseZ = collapseZ;
  p.pos.x = 0.4;
  p.pos.z = z;
  p.pos.y = -30;
  p.vel.x = 0;
  p.vel.y = -12;
  p.vel.z = 0;
  p.grounded = false;
  p.sliding = 0;
  p.diving = false;
  p.eliminated = false;
  p.seated = false;
  p.respawnAt = null;
  p.voidTries = 0;
  const near = groundAt(race.course, 0, z) || groundAt(race.course, 0, z - 10);
  if (near) {
    p.lastSafe = { x: near.px || near.x || 0, y: near.y, z: near.pz || near.z || z };
    p.firmSafe = { x: p.lastSafe.x, y: p.lastSafe.y, z: p.lastSafe.z };
  } else {
    p.firmSafe = null;
  }
  const t0 = race.time;
  let stood = null;
  let lowest = p.pos.y;
  for (let i = 0; i < 200; i++) {
    step(race, 1 / 60, { x: 0, z: 0, jump: false, dive: false, grab: false, holdJump: false });
    if (p.pos.y < lowest) lowest = p.pos.y;
    if (stood == null && p.grounded && p.pos.y > -1 && p.pos.z > race.collapseZ + 4) stood = race.time - t0;
    if (stood != null && race.time - t0 > stood + 0.4) break;
  }
  return {
    x: +p.pos.x.toFixed(1),
    y: +p.pos.y.toFixed(1),
    z: +p.pos.z.toFixed(1),
    collapse: race.collapseZ,
    grounded: !!p.grounded,
    dt: stood == null ? null : +stood.toFixed(2),
    tries: p.voidTries || 0,
    low: +lowest.toFixed(1),
  };
}

const finals = [
  { planet: 1, plan: { ship: true, start: 170, seconds: 64 } },
  { planet: 2, plan: { ship: true, start: 250, seconds: 64 } },
  { planet: 3, plan: { ship: true, start: 170, seconds: 64 } },
];
const rows = [];
for (const fin of finals) {
  for (const z of [380, 430, 500]) {
    for (let n = 0; n < 10; n++) {
      const race = openRound(7, fin.planet, fin.plan);
      const row = dropAt(race, z, z - 68);
      rows.push({ planet: fin.planet, z, n, ...row });
      assert(row.grounded, "P" + fin.planet + " z" + z + " #" + n + " not grounded " + JSON.stringify(row));
      assert(row.z > row.collapse + 4, "P" + fin.planet + " z" + z + " behind collapse " + JSON.stringify(row));
      assert(Math.abs(row.z - z) < 48, "P" + fin.planet + " z" + z + " too far from fall " + JSON.stringify(row));
      assert(row.dt != null && row.dt <= 3, "P" + fin.planet + " z" + z + " slow stand " + JSON.stringify(row));
      assert(row.tries < 3, "P" + fin.planet + " z" + z + " void loop " + JSON.stringify(row));
    }
  }
}
const early = dropAt(openRound(7, 1, finals[0].plan), 318, 240);
assert(early.grounded && early.dt <= 3 && early.z > early.collapse + 4, "before ice " + JSON.stringify(early));

const crownPlan = { kind: "crown", start: 176, seconds: 56, crown: { z: 210, y: 5.6, r: 4.4 } };
const crowns = [];
for (const seed of [4, 7, 11]) {
  const race = openRound(seed, 3, crownPlan);
  race.time = 4;
  const row = dropAt(race, 325, race.collapseZ);
  crowns.push({ seed, ...row });
  assert(row.grounded && row.dt != null && row.dt <= 3, "crown " + seed + " " + JSON.stringify(row));
  assert(row.z > 250, "crown pulled to dive hole " + JSON.stringify(row));
}

console.log("drops", rows.length, "early", JSON.stringify(early));
for (const row of rows.filter((r) => r.n === 0)) console.log("P" + row.planet, "fall", row.z, "got", row.x, row.y, row.z, "collapse", row.collapse, "stand", row.dt);
console.log("crowns", crowns.map((c) => "s" + c.seed + " " + c.x + "," + c.y + "," + c.z + " t" + c.dt).join(" | "));
console.log("b22 respawn ok");
