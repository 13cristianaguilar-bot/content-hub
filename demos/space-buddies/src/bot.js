// Scripted player for the playtest harness. Wish is world-space, same as the sim steer.

import { groundAt } from "./course.js";

function clampWish(x, z) {
  const mag = Math.hypot(x, z);
  if (mag > 1) {
    x /= mag;
    z /= mag;
  }
  return { x, z };
}

function nextPoint(race, p) {
  const routes = (race.course && race.course.routes) || [race.course.waypoints];
  const wps = routes[0] || [];
  let best = wps.length ? wps[wps.length - 1] : { x: p.pos.x, y: p.pos.y, z: p.pos.z + 6 };
  for (let i = 0; i < wps.length; i++) {
    if (wps[i].z > p.pos.z + 2) {
      best = wps[i];
      break;
    }
  }
  return best;
}

function obstacleAhead(race, p) {
  const lists = [
    ["bump", race.course.bumpers],
    ["bar", race.course.spinners],
    ["bar", race.course.sweepers],
    ["bump", race.course.pendulums],
    ["bump", race.course.rollers],
    ["bump", race.course.hoppers],
    ["bump", race.course.blockers],
  ];
  for (let i = 0; i < lists.length; i++) {
    const kind = lists[i][0];
    const list = lists[i][1];
    if (!list) continue;
    for (let j = 0; j < list.length; j++) {
      const o = list[j];
      if (!o || o.ship) continue;
      const dz = o.z - p.pos.z;
      const dx = (o.x || 0) - p.pos.x;
      if (dz > 0.3 && dz < 3.4 && Math.abs(dx) < 1.8) return { kind, z: o.z };
    }
  }
  return null;
}

export function botWish(race, mode) {
  const none = { x: 0, z: 0, jump: false, dive: false, grab: false, holdJump: false };
  const p = race.player;
  if (!p || p.seated || p.eliminated) return none;
  if (mode === "still") return none;
  if (mode === "hold") {
    const t = race.time || 0;
    return { x: 0, z: 1, jump: (t % 0.7) < 0.12, dive: false, grab: false, holdJump: false };
  }
  if (mode === "steer") {
    const steered = botWish(race, "follow");
    steered.dive = false;
    const bars = (race.course && race.course.sweepers) || [];
    for (let i = 0; i < bars.length; i++) {
      const sw = bars[i];
      if (!sw || !sw.gateBar) continue;
      const dzb = sw.z - p.pos.z;
      if (dzb > 2.4 && dzb < 3.8) steered.jump = true;
    }
    return steered;
  }
  if (mode === "spam") {
    const t = race.time || 0;
    return { x: 0, z: 0, jump: Math.floor(t * 7) % 2 === 0, dive: Math.floor(t * 5) % 2 === 0, grab: false, holdJump: false };
  }
  if (mode === "reverse") return { x: 0, z: -1, jump: false, dive: false, grab: false, holdJump: false };
  if (mode === "edge") {
    return { x: p.pos.x >= 0 ? 1 : -1, z: 0.15, jump: ((race.time || 0) % 1.3) < 0.12, dive: false, grab: false, holdJump: false };
  }
  if (mode === "wall") return { x: 0.92, z: 0.4, jump: false, dive: false, grab: false, holdJump: false };

  const ship = race.course && race.course.ship;
  const point = nextPoint(race, p);
  let tx = point.x;
  let tz = point.z;
  if (race.shipRound && ship && p.pos.z > ship.z - 24) {
    tx = ship.x;
    tz = ship.z - 4.2;
  } else if (race.gate && p.pos.z > race.gate.z - 16) {
    tx = race.gate.x;
    tz = race.gate.z + 1.2;
  } else if (race.kind === "crown" && race.crown) {
    const c = race.crown;
    const hx = c.homeX == null ? c.x : c.homeX;
    const hz = c.homeZ == null ? c.z : c.homeZ;
    const holder = c.holder >= 0 ? race.racers.find((r) => r.id === c.holder && !r.eliminated && !r.qualified) : null;
    if (holder && holder !== p) {
      tx = holder.pos.x;
      tz = holder.pos.z;
    } else if (holder === p) {
      const arena = c.arena || 14;
      const ox = p.pos.x - hx;
      const oz = p.pos.z - hz;
      if (Math.hypot(ox, oz) > arena * 0.55) {
        tx = hx;
        tz = hz;
      } else {
        tx = p.pos.x + Math.cos((race.time || 0) * 0.8) * 4;
        tz = p.pos.z + Math.sin((race.time || 0) * 0.6) * 4;
      }
    } else {
      tx = c.px == null ? c.x : c.px;
      tz = c.pz == null ? c.z : c.pz;
    }
  } else if (race.kind === "survival" && race.survival) {
    const s = race.survival;
    const hx = s.homeX == null ? s.x : s.homeX;
    const hz = s.homeZ == null ? s.z : s.homeZ;
    tx = hx + Math.min(3.8, (s.homeR || 8) * 0.34);
    tz = hz;
  }
  let gateDive = false;
  let diveGap = false;
  let gapJump = false;
  const bars = (race.course && race.course.sweepers) || [];
  for (let i = 0; i < bars.length; i++) {
    const sw = bars[i];
    if (!sw || !sw.gateBar) continue;
    const dzb = sw.z - p.pos.z;
    if (dzb > 1.0 && dzb < 5.5) gateDive = true;
  }
  if (race.kind !== "survival") {
    const holes = (race.course && race.course.holes) || [];
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      const ahead = h.z - p.pos.z;
      const edge = ahead - h.rz;
      if (h.dive && edge > 2.2 && edge < 4.4) diveGap = true;
      if (h.dive && edge > 0.2 && edge < 1.4) gapJump = true;
      if (h.dive) continue;
      if (ahead > 0.4 && ahead < 14) {
        const side = h.side || 1;
        tx = h.x + side * (h.rx + 1.6);
      }
    }
  }
  let dx = tx - p.pos.x;
  let dz = tz - p.pos.z;
  if (p.botMarkZ == null) {
    p.botMarkZ = p.pos.z;
    p.botMarkT = race.time || 0;
  }
  if (p.pos.z > p.botMarkZ + 1.2) {
    p.botMarkZ = p.pos.z;
    p.botMarkT = race.time || 0;
  }
  const stalled = race.kind !== "survival" && (race.time || 0) - (p.botMarkT || 0) > 1.6;
  if (stalled) dx += Math.sin((race.time || 0) * 6) * 4;
  const wish = clampWish(dx, dz);
  const obs = obstacleAhead(race, p);
  const rise = (point.y || 0) - p.pos.y;
  const boarding = race.shipRound && ship && Math.abs(p.pos.x - ship.x) < 5 && p.pos.z > ship.z - 10 && p.pos.z < ship.z + 1;
  const shelf = groundAt(race.course, p.pos.x, p.pos.z + 1.15);
  const grab = !!(shelf && shelf.y > p.pos.y + 1.35 && shelf.y < p.pos.y + 2.15);
  const jump = !boarding && !gateDive && (gapJump || !!(point.gap) || rise > 0.55 || !!(obs && obs.kind !== "bar") || stalled);
  let crownGrab = false;
  let crownDive = false;
  if (race.kind === "survival") {
    return { x: wish.x, z: wish.z, jump: false, dive: false, grab: false, holdJump: false };
  }
  if (race.kind === "crown" && race.crown && race.crown.holder >= 0 && race.crown.holder !== p.id) {
    const holder = race.racers.find((r) => r.id === race.crown.holder);
    if (holder) {
      const cd = Math.hypot(holder.pos.x - p.pos.x, holder.pos.z - p.pos.z);
      if (cd < 2.3) crownGrab = true;
      if (cd < 3.5 && cd > 1.1) crownDive = true;
    }
  }
  return {
    x: wish.x,
    z: wish.z,
    jump,
    dive: gateDive || diveGap || crownDive || !!(obs && obs.kind === "bar"),
    grab: grab || crownGrab,
    holdJump: false,
  };
}
