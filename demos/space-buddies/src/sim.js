import { COLORS } from "./config.js";
import { floorsAt, groundAt } from "./course.js";
import { emptyFeel, isSnag, isUnfair, pushMark } from "./feel.js";

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function hypot(x, z) {
  return Math.hypot(x, z);
}

export function createRace(course, cfg, seed = 1) {
  const rand = mulberry32(seed || 1);
  const spots = course.spawns.slice();
  const playerSpot = spots.find((s) => s.col === 0 && s.row === spots[0].row + 3) || spots[Math.min(8, spots.length - 1)];
  const rest = spots.filter((s) => s !== playerSpot);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = rest[i];
    rest[i] = rest[j];
    rest[j] = tmp;
  }

  const racers = [];
  for (let i = 0; i < cfg.racers; i++) {
    const spot = i === 0 ? playerSpot : rest[i - 1] || playerSpot;
    const speed = i === 0 ? cfg.playerSpeed : cfg.botSpeeds[Math.min(i - 1, cfg.botSpeeds.length - 1)];
    racers.push({
      id: i,
      isPlayer: i === 0,
      useAI: i !== 0,
      color: COLORS[i % COLORS.length],
      pos: { x: spot.x, y: spot.y, z: spot.z },
      lastSafe: { x: spot.x, y: spot.y, z: spot.z },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      grounded: true,
      platformId: null,
      coyote: cfg.coyoteTime,
      buffer: 0,
      ungroundT: 0,
      flail: 0,
      invuln: 0.4,
      controlLock: 0,
      sliding: 0,
      squash: 0,
      seated: false,
      seatIndex: -1,
      eliminated: false,
      cp: 0,
      padCd: 0,
      canGlide: 0,
      qualified: false,
      grabT: 0,
      boost: 0,
      bumpCd: 0,
      spinCd: 0,
      diveCd: 0,
      knockCd: 0,
      diving: false,
      wasDiving: false,
      dashX: 0,
      dashZ: 1,
      onIce: false,
      emote: "idle",
      attached: false,
      profile: {
        speed,
        skill: speed > 0.96 ? 0.94 : speed > 0.86 ? 0.78 : 0.5,
        mistake: i === 0 ? 0 : speed > 0.96 ? 0.012 : speed > 0.86 ? 0.035 : 0.07,
        phase: rand() * 6,
      },
      wait: i === 0 ? 0 : (spot.row || 0) * 0.42 + rand() * 0.55,
      stumble: 0,
      wp: 0,
      routeId: (i + (seed % 3)) % 3,
      lane: [-2.6, 1.9, -0.7, 2.5, 0.3, -1.8, 1.2][(i + (seed % 7)) % 7],
      laneSign: (i + seed) % 2 === 0 ? 1 : -1,
    });
  }

  const race = {
    cfg,
    course,
    racers,
    player: racers[0],
    seed,
    rand,
    phase: "countdown",
    countClock: 0,
    countCue: -1,
    time: 0,
    collapseZ: course.zones[0].z0 - 16,
    collapseSpeed: 1,
    seats: Array(cfg.seats).fill(null),
    seatsFilled: 0,
    lastSeatEvent: false,
    result: null,
    launchT: 0,
    launchV: 0,
    launchY: 0,
    shipY: course.ship.y,
    events: [],
    platforms: course.platforms.map((p) => ({ ...p })),
    spinners: course.spinners.map((s) => ({ ...s })),
    geysers: course.geysers.map((g) => ({ ...g })),
    rollers: course.rollers.map((r) => ({ ...r })),
    hoppers: course.hoppers.map((h) => ({ ...h })),
    flyers: course.flyers.map((f) => ({ ...f })),
    pendulums: course.pendulums.map((p) => ({ ...p, bobX: p.x, bobY: p.y - p.len, bobZ: p.z })),
    sweepers: course.sweepers.map((s) => ({ ...s })),
    lavaY: cfg.lavaStartY,
    coins: 0,
    crates: (course.crateSpawns || []).map((c) => ({ x: c.x, y: c.y, z: c.z, vx: 0, vz: 0 })),
    finishZ: null,
    shipRound: false,
    kind: "gate",
    crown: null,
    qualifyN: 0,
    qualCount: 0,
    shake: 0,
    activated: false,
    zoneId: "meadow",
    feel: cfg.feel ? emptyFeel() : null,
  };
  const span = Math.max(30, course.ship.z - course.zones[0].z0);
  race.collapseSpeed = span / Math.max(8, cfg.collapseArrive - cfg.collapseDelay);
  for (const chunk of course.chunks) {
    chunk.state = "solid";
    chunk.crackT = 0;
    chunk.fallT = 0;
    chunk.fallY = 0;
    chunk.dirty = true;
    chunk.tilt = 0;
    chunk.stepped = false;
    chunk.spawned = false;
  }
  return race;
}

export function resetRace(race, seed) {
  for (const chunk of race.course.chunks) {
    chunk.state = "solid";
    chunk.crackT = 0;
    chunk.fallT = 0;
    chunk.fallY = 0;
    chunk.dirty = true;
    chunk.tilt = 0;
    chunk.stepped = false;
  }
  const next = createRace(race.course, race.cfg, seed || ((race.seed + 17) >>> 0));
  Object.assign(race, next);
  race.fallers = [];
  race.finishOrder = [];
  race.cpLog = [];
  race.botBumpEvents = 0;
  race.botBumpPlays = 0;
  return race;
}

function walkable(tile) {
  return tile && (tile.state === "solid" || tile.state === "cracking" || tile.kept);
}

function canStep(y, nextY, top) {
  const climb = top - y;
  if (climb > 0.42) return false;
  if (y > top + 0.08 && nextY > top + 0.08) return false;
  return true;
}

export function cameraAboveFloor(camY, floorY) {
  const min = floorY + 1;
  return camY < min ? min : camY;
}

export function cameraFloor(sampled, last, playerY) {
  if (sampled != null && Number.isFinite(sampled)) return sampled;
  if (last != null && Number.isFinite(last)) return last;
  return playerY > 0 ? playerY : 0;
}

function platformSurface(p, x, z) {
  if (p.axis !== "seesaw") return p.y;
  const face = p.face || 0;
  const along = (x - p.x) * Math.cos(face) + (z - p.z) * Math.sin(face);
  return p.originY - along * Math.sin(p.tilt || 0);
}

function crackUnder(race, r) {
  if (!r.grounded) return;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || !chunk.fragile || chunk.stepped || chunk.state !== "solid") continue;
    const nx = (r.pos.x - pad.x) / pad.rx;
    const nz = (r.pos.z - pad.z) / pad.rz;
    if (nx * nx + nz * nz > 1) continue;
    if (Math.abs(r.pos.y - pad.y) > 0.5) continue;
    chunk.stepped = true;
    chunk.state = "cracking";
    chunk.crackT = race.cfg.fragileCrack;
    chunk.dirty = true;
    r.hazardAt = race.time;
    race.events.push({ t: "crack", x: pad.x, z: pad.z });
    return;
  }
}

function sweepGround(race, r, y0, y1) {
  const drop = Math.abs(y0 - y1);
  const run = Math.hypot(r.pos.x - r.prevX, r.pos.z - r.prevZ);
  const steps = Math.max(1, Math.min(8, Math.ceil(Math.max(drop, run) / 0.4)));
  let best = null;
  const offsets = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const yTop = y0 + (y1 - y0) * ((s - 1) / steps);
    const yBot = y0 + (y1 - y0) * t;
    const x = r.prevX + (r.pos.x - r.prevX) * t;
    const z = r.prevZ + (r.pos.z - r.prevZ) * t;
    for (let o = 0; o < offsets.length; o++) {
      const gnd = sampleGround(race, x + offsets[o][0], z + offsets[o][1], Math.max(yTop, yBot), Math.min(yTop, yBot));
      if (!gnd) continue;
      if (!best || gnd.y >= best.y) best = gnd;
    }
    if (best && yBot <= best.y + 0.08 && yTop >= best.y - 0.2) return best;
  }
  return best && Math.min(y0, y1) <= best.y + 0.08 ? best : null;
}

function inDiveHole(course, x, z) {
  const holes = (course && course.holes) || [];
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    if (!h.dive) continue;
    const nx = (x - h.x) / h.rx;
    const nz = (z - h.z) / h.rz;
    if (nx * nx + nz * nz <= 1) return true;
  }
  return false;
}

function inHole(course, x, z) {
  const holes = (course && course.holes) || [];
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    const nx = (x - h.x) / h.rx;
    const nz = (z - h.z) / h.rz;
    if (nx * nx + nz * nz <= 1) return true;
  }
  return false;
}

function holeBlocks(race, x, z) {
  if (!inHole(race.course, x, z)) return false;
  const tiles = floorsAt(race.course, x, z);
  let onStart = false;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] && tiles[i].starter != null) onStart = true;
  if (!onStart) return true;
  if (race.kind === "crown" || race.shipRound || race.kind === "ship") return false;
  if ((race.startZ || 0) > 470) return false;
  return true;
}

function sampleGround(race, x, z, y, nextY) {
  let best = null;
  const plats = race.platforms;
  for (let i = 0; i < plats.length; i++) {
    const p = plats[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz > p.radius * p.radius) continue;
    const top = platformSurface(p, x, z);
    if (!canStep(y, nextY, top)) continue;
    if (!best || top >= best.y) best = { y: top, platformId: i, tile: null };
  }
  const tiles = holeBlocks(race, x, z) ? [] : floorsAt(race.course, x, z);
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (tile && walkable(tile) && canStep(y, nextY, tile.y)) {
      if (!best || tile.y >= best.y - 0.02) best = { y: tile.y, platformId: null, tile };
    }
  }
  return best;
}

function supportNear(race, x, z, y) {
  const tiles = holeBlocks(race, x, z) ? [] : floorsAt(race.course, x, z);
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    if (tile && walkable(tile) && Math.abs(tile.y - y) < 1.4) return true;
  }
  for (const p of race.platforms) {
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz <= p.radius * p.radius && Math.abs(p.y - y) < 1.6) return true;
  }
  return false;
}

function inWind(race, r) {
  for (const w of race.course.winds) {
    if (r.pos.z >= w.z0 && r.pos.z <= w.z1 && r.pos.x >= w.x0 && r.pos.x <= w.x1 && r.pos.y >= w.y0 && r.pos.y <= w.y1) {
      return w;
    }
  }
  return null;
}

function knock(race, r, ix, iz, iy) {
  if (r.seated || r.eliminated || r.invuln > 0 || r.knockCd > 0 || r.lockImmune > 0) return;
  r.vel.x += ix;
  r.vel.z += iz;
  r.vel.y = Math.max(r.vel.y, iy);
  r.grounded = false;
  r.platformId = null;
  r.ungroundT = Math.max(r.ungroundT, 0.08);
  r.flail = Math.min(1.4, Math.max(r.flail, race.cfg.stunTime));
  r.controlLock = Math.min(1.4, Math.max(r.controlLock, race.cfg.stunTime));
  r.knockCd = race.cfg.knockCooldown;
  r.sliding = 0;
  r.hazardAt = race.time;
  race.events.push({ t: "bump", id: r.id, big: true, obstacle: true, x: r.pos.x, z: r.pos.z });
  if (r.isPlayer) race.shake = Math.max(race.shake, 0.72);
}

function ageLocks(r, dt) {
  if (r.lockImmune > 0) {
    r.lockImmune -= dt;
    r.controlLock = 0;
    r.grabT = 0;
    if (r.flail > 0.12) r.flail = 0.12;
    r.lockAge = 0;
    return;
  }
  const held = r.controlLock > 0.04 || r.flail > 0.25 || r.grabT > 0.25;
  if (!held) {
    r.lockAge = 0;
    return;
  }
  r.lockAge = (r.lockAge || 0) + dt;
  if (r.lockAge < 2) return;
  r.controlLock = 0;
  r.flail = 0;
  r.grabT = 0;
  r.sliding = 0;
  r.lockAge = 0;
  r.lockImmune = 1.2;
}

function spotOnFloor(race, x, z) {
  if (holeBlocks(race, x, z)) return null;
  const floors = (race.course.floors || []).concat(race.course.lanePads || []);
  let best = null;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (pad.starter != null && (race.course.activeStart == null || Math.abs(race.course.activeStart - pad.starter) > 4.5)) continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || (chunk.state !== "solid" && chunk.state !== "cracking")) continue;
    const nx = (x - pad.x) / pad.rx;
    const nz = (z - pad.z) / pad.rz;
    const guard = pad.zone === "meadow" ? 1.08 : 0.98;
    if (nx * nx + nz * nz > guard) continue;
    if (!best || pad.y >= best.y) best = { x, y: pad.y, z };
  }
  return best;
}

function findRespawnTile(race, r) {
  const behind = behindFall(race, r.pos.x, r.pos.z);
  if (behind) return behind;
  return firstAhead(race, r.pos.x, r.pos.z);
}

function crownDisc(race, pad) {
  if (race.kind !== "crown" || !race.crown || !pad || pad.zone !== "sky") return false;
  const c = race.crown;
  return Math.hypot(pad.x - c.x, pad.z - c.z) < 4 && Math.abs(pad.y - (c.y || 0)) < 1.4;
}

function keepOnRim(race, r) {
  if (r.seated || r.eliminated) return;
  if (r.ungroundT > 0 && r.vel.y > 3) return;
  if (inDiveHole(race.course, r.pos.x, r.pos.z)) return;
  if (spotOnFloor(race, r.pos.x, r.pos.z)) return;
  const floors = race.course.floors || [];
  let best = null;
  let bestLip = 1e9;
  let bridge = false;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (pad.starter != null && (race.course.activeStart == null || Math.abs(race.course.activeStart - pad.starter) > 4.5)) continue;
    if (pad.zone === "ship") continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.fragile || chunk.state === "falling" || chunk.state === "gone") continue;
    if (Math.abs(r.pos.y - pad.y) > 1.5) continue;
    if (pad.bridge) {
      if (pad.zone === "sky" && race.kind !== "gate") continue;
      const dx = r.pos.x - pad.x;
      const dz = r.pos.z - pad.z;
      const along = dx * pad.ax + dz * pad.az;
      if (Math.abs(along) > pad.rz * 1.15) continue;
      const lat = Math.hypot(dx - pad.ax * along, dz - pad.az * along);
      const lip = lat - pad.rx;
      const reach = pad.zone === "meadow" || pad.zone === "sky" ? 8.5 : 1.7;
      if (lip < 0 || lip > reach || lip >= bestLip) continue;
      bestLip = lip;
      best = pad;
      bridge = true;
      continue;
    }
    if (pad.rx < 4 || pad.rz < 4) continue;
    if (pad.zone === "sky" && race.kind !== "gate" && !crownDisc(race, pad)) continue;
    const nx = (r.pos.x - pad.x) / pad.rx;
    const nz = (r.pos.z - pad.z) / pad.rz;
    const len = Math.hypot(nx, nz);
    if (len < 1) continue;
    const lip = (len - 1) * Math.min(pad.rx, pad.rz);
    if (lip < bestLip) {
      bestLip = lip;
      best = pad;
      bridge = false;
    }
  }
  const rimReach = !best ? 0 : best.bridge && (best.zone === "meadow" || best.zone === "sky") ? 8.5 : 1.7;
  if (!best || bestLip > rimReach) return;
  if (bridge) {
    const dx = r.pos.x - best.x;
    const dz = r.pos.z - best.z;
    const along = dx * best.ax + dz * best.az;
    const lx = dx - best.ax * along;
    const lz = dz - best.az * along;
    const lat = Math.hypot(lx, lz) || 1;
    const keep = best.rx * 0.94;
    r.pos.x = best.x + best.ax * along + (lx / lat) * keep;
    r.pos.z = best.z + best.az * along + (lz / lat) * keep;
    const ox = lx / lat;
    const oz = lz / lat;
    const outV = r.vel.x * ox + r.vel.z * oz;
    if (outV > 0) {
      r.vel.x -= ox * outV;
      r.vel.z -= oz * outV;
    }
    return;
  }
  const nx = (r.pos.x - best.x) / best.rx;
  const nz = (r.pos.z - best.z) / best.rz;
  const len = Math.hypot(nx, nz) || 1;
  const scale = 0.98 / len;
  r.pos.x = best.x + nx * best.rx * scale;
  r.pos.z = best.z + nz * best.rz * scale;
  const ox = nx / len;
  const oz = nz / len;
  const outV = r.vel.x * ox + r.vel.z * oz;
  if (outV > 0) {
    r.vel.x -= ox * outV;
    r.vel.z -= oz * outV;
  }
}

function pullOnto(race, r, dry) {
  if (r.seated || r.eliminated || race.kind === "survival") return false;
  if (inHole(race.course, r.pos.x, r.pos.z)) return false;
  if (race.time - (r.hazardAt || -99) < 2) return false;
  if (race.collapseZ != null && r.pos.z < race.collapseZ + 3) return false;
  const lava = race.course && race.course.lava;
  if (lava && r.pos.z > lava.z0 && r.pos.z < lava.z1 && r.pos.x > lava.x0 && r.pos.x < lava.x1) return false;
  const floors = race.course.floors || [];
  let best = null;
  let bestLip = 1e9;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (pad.starter != null) continue;
    if (pad.zone === "ship" || (pad.zone === "sky" && race.kind !== "gate")) continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.fragile || chunk.state === "falling" || chunk.state === "gone") continue;
    if (pad.bridge) {
      const dx = r.pos.x - pad.x;
      const dz = r.pos.z - pad.z;
      const along = dx * pad.ax + dz * pad.az;
      if (Math.abs(along) > pad.rz) continue;
      const lat = Math.hypot(dx - pad.ax * along, dz - pad.az * along);
      const lip = lat - pad.rx;
      const reach = pad.zone === "meadow" || pad.zone === "sky" ? 8.5 : 4.8;
      if (lip > reach || lip >= bestLip) continue;
      bestLip = lip;
      best = { pad, bridge: true, along, lat, dx, dz };
    } else if (pad.rx >= 3.5 && pad.rz >= 3.5) {
      const nx = (r.pos.x - pad.x) / pad.rx;
      const nz = (r.pos.z - pad.z) / pad.rz;
      const len = Math.hypot(nx, nz);
      const lip = (len - 1) * Math.min(pad.rx, pad.rz);
      const discReach = pad.zone === "sky" ? 6 : 3.4;
      if (lip > discReach || lip >= bestLip) continue;
      bestLip = lip;
      best = { pad, bridge: false, len, nx, nz };
    }
  }
  if (!best) return false;
  if (dry) {
    const chunk = race.course.chunks[best.pad.chunk];
    return !!(chunk && chunk.state === "solid");
  }
  const pad = best.pad;
  if (best.bridge && best.lat > pad.rx) {
    const lx = best.dx - pad.ax * best.along;
    const lz = best.dz - pad.az * best.along;
    const lat = best.lat || 1;
    const keep = pad.rx * 0.92;
    r.pos.x = pad.x + pad.ax * best.along + (lx / lat) * keep;
    r.pos.z = pad.z + pad.az * best.along + (lz / lat) * keep;
  } else if (!best.bridge && best.len > 1) {
    const scale = 0.96 / best.len;
    r.pos.x = pad.x + best.nx * pad.rx * scale;
    r.pos.z = pad.z + best.nz * pad.rz * scale;
  }
  r.pos.y = pad.y;
  r.vel.y = 0;
  r.vel.x *= 0.35;
  r.vel.z *= 0.35;
  r.grounded = true;
  r.rescue = 0.35;
  return true;
}

function missFooting(race, r) {
  if (pullOnto(race, r)) return;
  if (!race.edgeFalls) race.edgeFalls = { total: 0, bare: 0 };
  const lava = race.course && race.course.lava;
  const inLava = lava && r.pos.z > lava.z0 && r.pos.z < lava.z1 && r.pos.x > lava.x0 && r.pos.x < lava.x1;
  let floorGone = false;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    const nx = (r.pos.x - pad.x) / pad.rx;
    const nz = (r.pos.z - pad.z) / pad.rz;
    if (nx * nx + nz * nz > 1.4) continue;
    const chunk = race.course.chunks[pad.chunk];
    if (chunk && (chunk.state === "falling" || chunk.state === "gone" || chunk.state === "cracking")) floorGone = true;
  }
  let inGap = false;
  const gaps = (race.course && race.course.gaps) || [];
  for (let g = 0; g < gaps.length; g++) {
    const gap = gaps[g];
    if ((r.pos.x - gap.x) ** 2 + (r.pos.z - gap.z) ** 2 < gap.r * gap.r) inGap = true;
  }
  const marked = inLava || floorGone || inGap || race.kind === "crown" || (race.collapseZ != null && r.pos.z < race.collapseZ + 4);
  if (floorGone) r.hitCause = "tile";
  if (marked) r.hazardAt = race.time;
  race.edgeFalls.total++;
  const freshHit = race.time - (r.hazardAt || -99) < 2;
  const fallCause = floorGone ? "tile" : (freshHit && r.hitCause ? r.hitCause : "");
  if (!fallCause && !marked) race.edgeFalls.bare++;
  if (r.isPlayer && !r.whistleSent && (race.kind === "crown" || race.kind === "survival")) {
    r.whistleSent = true;
    r.whistleAt = race.time;
    race.events.push({ t: "fall", id: r.id });
  }
  if (race.kind === "survival" && race.phase === "race" && !r.eliminated && !r.qualified && !r.seated) {
    const tagged = fallCause === "sweeper" || fallCause === "tile" || fallCause === "bump";
    const bot = !r.isPlayer && r.useAI;
    if (bot && race.survival && !tagged) {
      if (!fallCause && !marked) race.edgeFalls.bare = Math.max(0, race.edgeFalls.bare - 1);
      const s = race.survival;
      r.pos.x = s.homeX == null ? s.x : s.homeX;
      r.pos.z = s.homeZ == null ? s.z : s.homeZ;
      const foot = groundAt(race.course, r.pos.x, r.pos.z);
      r.pos.y = foot ? foot.y : (s.y || 0);
      r.vel.x = 0;
      r.vel.y = 0;
      r.vel.z = 0;
      r.grounded = true;
      r.airStuck = 0;
      return;
    }
    r.eliminated = true;
    r.fell = true;
    if (!race.fallers) race.fallers = [];
    if (r.isPlayer) {
      if (!race.fallers.includes("YOU")) race.fallers.push("YOU");
    } else race.fallers.push("BUDDY");
    r.vel.x = 0;
    r.vel.y = 0;
    r.vel.z = 0;
    r.grounded = false;
    if (!race.fallCauses) race.fallCauses = [];
    race.fallCauses.push({ id: r.id, cause: fallCause, t: race.time, bot: !r.isPlayer, x: r.pos.x, z: r.pos.z, y: r.pos.y });
    race.events.push({ t: "fallout", id: r.id, name: r.isPlayer ? "YOU" : "BUDDY", cause: fallCause });
    if (r.isPlayer && race.feel) {
      race.feel.dies++;
      pushMark(race.feel, r.pos.x, r.pos.z, "die");
    }
    return;
  }
  doRespawn(race, r);
}

const ONE_PAD = 12;

function floorAlive(race, pad) {
  if (!pad || pad.zone === "ship") return false;
  const chunk = race.course.chunks[pad.chunk];
  if (!chunk || chunk.state === "falling" || chunk.state === "gone" || chunk.fragile) return false;
  if (race.collapseZ != null && pad.z < race.collapseZ + 4) return false;
  return true;
}

function spotOnPad(pad, x, z) {
  const px = pad.x + Math.max(-pad.rx * 0.45, Math.min(pad.rx * 0.45, x - pad.x));
  const front = pad.z + pad.rz * 0.45;
  const back = pad.z - pad.rz * 0.45;
  let pz = Math.min(z - 0.2, front);
  if (pz < back) pz = back;
  if (pz > z + 0.2) return null;
  return { x: px, y: pad.y, z: pz };
}

function behindFall(race, x, z) {
  const floors = race.course.floors || [];
  let best = null;
  let bestD = 1e9;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (!floorAlive(race, pad)) continue;
    if (pad.z - pad.rz > z + 0.3) continue;
    let spot = spotOnPad(pad, x, z);
    if (spot && !groundAt(race.course, spot.x, spot.z)) spot = pad.z <= z + 0.2 ? { x: pad.x, y: pad.y, z: pad.z } : null;
    if (!spot || spot.z > z + 0.25 || !groundAt(race.course, spot.x, spot.z)) continue;
    const d = (z - spot.z) + Math.abs(spot.x - x) * 0.35;
    if (d < bestD) {
      bestD = d;
      best = spot;
    }
  }
  const cps = (race.course && race.course.checkpoints) || [];
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (cp.z > z + 0.25) continue;
    if (race.collapseZ != null && cp.z < race.collapseZ + 4) continue;
    const under = groundAt(race.course, cp.x || 0, cp.z);
    if (!under || under.fragile) continue;
    const d = (z - cp.z) + Math.abs((cp.x || 0) - x) * 0.2;
    if (d < bestD) {
      bestD = d;
      best = { x: cp.x || 0, y: under.y, z: cp.z };
    }
  }
  return best;
}

function firstAhead(race, x, z) {
  const cap = z + ONE_PAD;
  const floors = race.course.floors || [];
  let best = null;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (!floorAlive(race, pad)) continue;
    const back = pad.z - Math.min(pad.rz * 0.55, ONE_PAD);
    if (back > cap) continue;
    const spot = { x: pad.x + Math.max(-pad.rx * 0.4, Math.min(pad.rx * 0.4, x - pad.x)), y: pad.y, z: Math.min(cap, Math.max(back, pad.z)) };
    if (spot.z > cap + 0.05) continue;
    if (!best || spot.z < best.z - 0.05 || (Math.abs(spot.z - best.z) < 0.2 && Math.abs(spot.x - x) < Math.abs(best.x - x))) best = spot;
  }
  return best;
}

function nearestAhead(race, x, z) {
  const behind = behindFall(race, x, z);
  if (behind) return behind;
  return firstAhead(race, x, z);
}

function clampBeforeDive(race, spot, fell) {
  if (!spot || !fell) return spot;
  const holes = (race.course && race.course.holes) || [];
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    if (!h.dive) continue;
    const lip = h.z - h.rz;
    const tail = h.z + h.rz;
    if (fell.z > tail + 30) continue;
    if (!(spot.z > lip && Math.abs((fell.x || spot.x) - h.x) < h.rx + 2 && Math.abs(spot.x - h.x) < h.rx + 6)) continue;
    const z = lip - 1.4;
    if (race.collapseZ != null && z < race.collapseZ + 4 && fell.z > race.collapseZ + 12) return spot;
    const under = groundAt(race.course, h.x, z);
    return { x: h.x, y: under ? under.y : spot.y, z };
  }
  return spot;
}

function clampBeforeGate(race, z0, spot) {
  if (!spot) return spot;
  const bars = race.sweepers || [];
  for (let i = 0; i < bars.length; i++) {
    const sw = bars[i];
    if (!sw.gateBar) continue;
    if (z0 < sw.z - 1 && spot.z > sw.z - 1) {
      const z = sw.z - 4.2;
      const under = groundAt(race.course, 0, z);
      return { x: 0, y: under ? under.y : spot.y, z };
    }
  }
  return spot;
}

function nearestSolid(race, x, z) {
  const behind = behindFall(race, x, z);
  if (behind) return behind;
  return firstAhead(race, x, z);
}

function blockedAt(race, x, y, z) {
  const list = (race.course && race.course.blockers) || [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (Math.abs((y || 0) - b.y) > 2.4) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < (b.r + 0.25) * (b.r + 0.25)) return true;
  }
  return false;
}

function padStand(race, pad, x, wantZ) {
  if (!pad || pad.zone === "ship") return null;
  const chunk = race.course.chunks[pad.chunk];
  if (!chunk || chunk.fragile) return null;
  const front = race.collapseZ;
  const minZ = front == null ? -1e9 : front + 4.2;
  const lip = pad.z + pad.rz * 0.72;
  const back = pad.z - pad.rz * 0.72;
  if (lip < minZ) return null;
  const gz = Math.min(lip, Math.max(back, wantZ == null ? minZ + 0.6 : wantZ));
  if (gz < minZ) return null;
  const offsets = [x - pad.x, 0, -2.2, 2.2, -4.2, 4.2, -6.4, 6.4];
  for (let i = 0; i < offsets.length; i++) {
    const gx = pad.x + Math.max(-pad.rx * 0.62, Math.min(pad.rx * 0.62, offsets[i]));
    const g = groundAt(race.course, gx, gz);
    if (!g || g.fragile || (front != null && gz < front + 4)) continue;
    if (holeBlocks(race, gx, gz)) continue;
    if (blockedAt(race, gx, g.y, gz)) continue;
    return { x: gx, y: g.y, z: gz };
  }
  return null;
}

function holeBetween(course, z0, z1, x) {
  const holes = (course && course.holes) || [];
  const lo = Math.min(z0, z1);
  const hi = Math.max(z0, z1);
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    if (h.z <= lo + 0.4 || h.z >= hi - 0.4) continue;
    if (Math.abs((x || 0) - h.x) <= h.rx + 1.5) return true;
  }
  return false;
}

function nearestRescue(race, x, z) {
  const floors = race.course.floors || [];
  const front = race.collapseZ;
  const found = [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (!pad || pad.zone === "ship") continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.fragile) continue;
    const ghost = !!(race.course && race.course.collapseClip) && front != null && front < chunk.z1 - 0.4;
    const solid = chunk.state === "solid";
    const cracking = chunk.state === "cracking" && chunk.crackT >= 0.45;
    const held = ghost && (chunk.state === "falling" || chunk.state === "gone" || chunk.state === "cracking");
    if (!solid && !cracking && !held) continue;
    const want = front != null && z < front + 4 ? Math.min(z + 8, front + 4.2) : z + 0.8;
    const gz = Math.max(pad.z - pad.rz * 0.62, Math.min(pad.z + pad.rz * 0.62, Math.max(z + 0.4, Math.min(want, pad.z + pad.rz * 0.62))));
    if (gz < z - 2 || gz > z + 80) continue;
    const gx = pad.x + Math.max(-pad.rx * 0.55, Math.min(pad.rx * 0.55, x - pad.x));
    if (holeBlocks(race, gx, gz)) continue;
    const g = groundAt(race.course, gx, gz);
    if (!g || g.fragile) continue;
    if (blockedAt(race, gx, g.y, gz)) continue;
    const ahead = gz - z;
    const dist = (ahead >= 0 ? ahead : -ahead * 0.35) + Math.abs(gx - x) * 0.15;
    found.push({ x: gx, y: g.y, z: gz, dist, solid, ahead });
  }
  const near = found.filter((c) => c.ahead <= 8.2 && c.ahead >= -2);
  const pool = near.length ? near : found;
  let best = null;
  for (let i = 0; i < pool.length; i++) {
    const c = pool[i];
    const better = !best
      || (near.length && c.solid && !best.solid)
      || ((near.length ? c.solid === best.solid : true) && c.dist < best.dist);
    if (better) best = c;
  }
  if (best) return { x: best.x, y: best.y, z: best.z };
  const ship = race.course && race.course.ship;
  if (ship && ship.z >= z - 2 && ship.z - z <= 8.2 && !holeBetween(race.course, z, ship.z, x)) {
    const g = groundAt(race.course, ship.x || 0, ship.z);
    if (g && !g.fragile) return { x: ship.x || 0, y: g.y, z: ship.z };
  }
  return null;
}

function stableRespawn(race, spot, capZ) {
  if (!spot) return spot;
  const cap = capZ == null ? spot.z + 0.25 : capZ;
  const on = groundAt(race.course, spot.x, spot.z);
  const convey = on && on.conveyX;
  const rim = on && on.ice && on.rx && ((spot.x - on.px) ** 2) / (on.rx * on.rx) + ((spot.z - on.pz) ** 2) / (on.rz * on.rz) > 0.2;
  const onOk = on && !on.fragile && !convey && !rim && on.z <= cap + 0.2 && (race.collapseZ == null || on.z >= race.collapseZ + 4);
  if (onOk && !(on.ice && on.pz > cap + 0.2)) return { x: on.ice ? on.px : spot.x, y: on.y, z: on.ice ? on.pz : spot.z };
  let best = null;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (!floorAlive(race, pad) || pad.conveyX) continue;
    if (pad.z > cap + 0.3) continue;
    const placed = spotOnPad(pad, spot.x, Math.min(spot.z, cap));
    if (!placed || placed.z > cap + 0.25) continue;
    const d = Math.abs(placed.z - spot.z) + Math.abs(placed.x - spot.x) * 0.35 + (pad.zone === "ice" ? 8 : 0);
    if (!best || d < best.d) best = { d, x: placed.x, y: placed.y, z: placed.z };
  }
  return best || (on && !on.fragile ? { x: on.px || spot.x, y: on.y, z: Math.min(cap, on.pz || spot.z) } : spot);
}

function legacyFindRespawnTile(race, r) {
  const safe = r.lastSafe;
  if (safe && safe.z > race.collapseZ + 2) {
    const on = spotOnFloor(race, safe.x, safe.z);
    if (on) return on;
  }
  const routes = race.course.routes || [race.course.waypoints];
  let best = null;
  let bestD = 1e9;
  const want = Math.max((safe && safe.z) || r.pos.z || 0, race.collapseZ + 8);
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    for (let w = 0; w < route.length; w++) {
      const wp = route[w];
      if (wp.z < race.collapseZ + 4) continue;
      const on = spotOnFloor(race, wp.x, wp.z);
      if (!on) continue;
      const d = Math.abs(wp.z - want) + (wp.z > want + 18 ? 40 : 0);
      if (d < bestD) {
        bestD = d;
        best = on;
      }
    }
  }
  if (best) return best;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || (chunk.state !== "solid" && chunk.state !== "cracking")) continue;
    if (pad.zone === "ship") continue;
    if (pad.z < race.collapseZ + 4) continue;
    return { x: pad.x, y: pad.y, z: pad.z };
  }
  return null;
}

function legacyNearestAhead(race, x, z) {
  const floors = race.course.floors || [];
  const minZ = race.collapseZ == null ? -1e9 : race.collapseZ + 4;
  let best = null;
  let bestD = 1e9;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.state === "falling" || chunk.state === "gone" || chunk.fragile) continue;
    if (pad.zone === "ship" || pad.z < minZ) continue;
    const d = Math.abs(pad.z - z) + Math.abs(pad.x - x) * 0.35;
    if (d < bestD) bestD = d, best = { x: pad.x, y: pad.y, z: pad.z };
  }
  return best;
}

function legacyNearestSolid(race, x, z) {
  const floors = race.course.floors || [];
  let best = null;
  let bestD = 1e9;
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.state === "falling" || chunk.state === "gone" || chunk.fragile) continue;
    if (pad.zone === "ship") continue;
    const d = (pad.x - x) ** 2 + (pad.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { x: pad.x, y: pad.y, z: pad.z };
    }
  }
  return best;
}

function legacyStableRespawn(race, spot) {
  if (!spot) return spot;
  const on = groundAt(race.course, spot.x, spot.z);
  const convey = on && on.conveyX;
  const rim = on && on.ice && on.rx && ((spot.x - on.px) ** 2) / (on.rx * on.rx) + ((spot.z - on.pz) ** 2) / (on.rz * on.rz) > 0.2;
  if (on && !convey && !rim) return { x: on.ice ? on.px : spot.x, y: on.y, z: on.ice ? on.pz : spot.z };
  let best = null;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (pad.conveyX || pad.zone === "ship") continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.state === "falling" || chunk.state === "gone" || chunk.fragile) continue;
    if (pad.z > spot.z + 6) continue;
    const d = Math.abs(pad.z - spot.z) + Math.abs(pad.x - spot.x) * 0.35 + (pad.zone === "ice" ? 8 : 0);
    if (!best || d < best.d) best = { d, x: pad.x, y: pad.y, z: pad.z };
  }
  return best || (on ? { x: on.px || spot.x, y: on.y, z: on.pz || spot.z } : spot);
}

function legacyRespawn(race, r) {
  const now = race.time || 0;
  const again = r.respawnAt != null && now - r.respawnAt < 2;
  r.respawnAt = now;
  if (again) r.voidTries = (r.voidTries || 0) + 1;
  else r.voidTries = 0;
  let spot = null;
  const onRing = race.kind === "crown" && race.crown && Math.hypot(r.pos.x - race.crown.x, r.pos.z - race.crown.z) < (race.crown.r || 4) + 8;
  if (onRing) {
    const c = race.crown;
    const ang = (r.id || 1) * 0.85;
    const rad = Math.min(2.2, (c.r || 4) * 0.5);
    const x = c.x + Math.cos(ang) * rad;
    const z = c.z + Math.sin(ang) * rad;
    const foot = groundAt(race.course, x, z);
    spot = { x, y: foot ? foot.y : (c.y || 0), z };
  } else {
    spot = r.voidTries > 0 && r.firmSafe ? r.firmSafe : legacyFindRespawnTile(race, r);
    if (!spot || r.voidTries > 1) spot = r.firmSafe || legacyNearestSolid(race, r.pos.x, r.pos.z);
    if (!spot) spot = legacyNearestSolid(race, 0, r.pos.z || 0);
    if (!spot && !r.useAI && (race.kind === "gate" || race.kind === "ship") && race.collapseZ != null && r.pos.z < race.collapseZ + 4) spot = nearestRescue(race, r.pos.x, r.pos.z);
    if (!spot) return;
    const under = groundAt(race.course, spot.x, spot.z);
    if (!under) {
      const solid = legacyNearestSolid(race, spot.x, spot.z);
      if (solid) spot = solid;
    } else {
      spot = { x: spot.x, y: under.y, z: spot.z };
    }
    spot = clampBeforeGate(race, r.pos.z, spot);
    if (r.isPlayer && r.sliding <= 0) {
      const next = clampBeforeDive(race, spot, { x: r.pos.x, z: r.pos.z });
      if (next && spot && next.z < spot.z - 0.5) next.diveHold = true;
      spot = next;
    }
  }
  const diveHold = !!(spot && spot.diveHold);
  if (spot) delete spot.diveHold;
  if (!diveHold) spot = legacyStableRespawn(race, spot);
  const fellFar = race.collapseZ != null && r.pos.z > race.collapseZ + 12;
  const illegal = !diveHold && (!spot || !groundAt(race.course, spot.x, spot.z) || (fellFar && spot.z < race.collapseZ + 4));
  if (illegal) spot = legacyNearestAhead(race, r.pos.x, r.pos.z);
  if (!spot || !groundAt(race.course, spot.x, spot.z)) spot = crownStand(race, r);
  if (!spot) return;
  r.pos.x = spot.x;
  r.pos.y = spot.y + 0.2;
  r.pos.z = spot.z;
  r.vel.x = 0;
  r.vel.y = 0;
  r.vel.z = 0;
  r.grounded = true;
  r.platformId = null;
  r.flail = 0;
  r.invuln = 0.85;
  r.controlLock = 0;
  r.lockAge = 0;
  r.airStuck = 0;
  r.stallT = 0;
  r.sliding = 0;
  r.diving = false;
  r.wasDiving = false;
  if (groundAt(race.course, spot.x, spot.z)) {
    r.lastSafe = { x: spot.x, y: spot.y, z: spot.z };
    if (!r.firmSafe || r.voidTries > 0) r.firmSafe = { x: spot.x, y: spot.y, z: spot.z };
  }
  r.rescue = 1.6;
  r.markX = spot.x;
  r.markZ = spot.z;
  race.events.push({ t: "respawn", id: r.id, fade: r.isPlayer });
  if (r.isPlayer) {
    race.shake = Math.max(race.shake, 0.3);
    if (race.feel) {
      race.feel.falls++;
      pushMark(race.feel, spot.x, spot.z, "fall");
      r.jumpArm = 0;
    }
  }
}


function crownStand(race, r) {
  if (race.kind !== "crown" || !race.crown) return null;
  const c = race.crown;
  const hx = c.homeX != null ? c.homeX : c.x;
  const hz = c.homeZ != null ? c.homeZ : c.z;
  if (hx == null || hz == null) return null;
  const ang = ((r.id || 0) + 1) * 1.17;
  const tries = [
    { x: hx + Math.cos(ang) * 3.2, z: hz + Math.sin(ang) * 3.2 },
    { x: hx, z: hz + 2.4 },
    { x: hx, z: hz },
  ];
  for (const t of tries) {
    const foot = groundAt(race.course, t.x, t.z);
    if (foot && !foot.fragile && foot.state !== "falling" && foot.state !== "gone") return { x: t.x, y: foot.y, z: t.z };
  }
  return null;
}

function doRespawn(race, r) {
  if (race.crown && race.crown.holder === r.id) dropCrown(race, r.lastSafe || { x: r.pos.x, y: r.pos.y, z: r.pos.z });
  if (!r.isPlayer) return legacyRespawn(race, r);
  const now = race.time || 0;
  const again = r.respawnAt != null && now - r.respawnAt < 2;
  r.respawnAt = now;
  if (again) r.voidTries = (r.voidTries || 0) + 1;
  else r.voidTries = 0;
  const fallX = r.pos.x;
  const fallZ = r.pos.z;
  if (race.crown && race.crown.holder === r.id) dropCrown(race, r.lastSafe || { x: fallX, y: r.pos.y, z: fallZ });
  let spot = null;
  const homeX = race.crown && race.crown.homeX != null ? race.crown.homeX : race.crown && race.crown.x;
  const homeZ = race.crown && race.crown.homeZ != null ? race.crown.homeZ : race.crown && race.crown.z;
  const onRing = race.kind === "crown" && race.crown && homeX != null && Math.hypot(fallX - homeX, fallZ - homeZ) < (race.crown.r || 2.2) + 1.1;
  if (onRing) {
    const c = race.crown;
    const ang = (r.id || 1) * 0.85;
    const rad = Math.min(1.4, (c.r || 2.2) * 0.5);
    const x = homeX + Math.cos(ang) * rad;
    const z = homeZ + Math.sin(ang) * rad;
    const foot = groundAt(race.course, x, z);
    spot = { x, y: foot ? foot.y : (c.homeY || c.y || 0), z };
  } else {
    const saved = r.voidTries > 0 && r.firmSafe ? r.firmSafe : r.lastSafe;
    const savedOk = saved && saved.z <= fallZ + 0.25 && (race.collapseZ == null || saved.z >= race.collapseZ + 4) && groundAt(race.course, saved.x, saved.z);
    const nearer = behindFall(race, fallX, fallZ);
    if (savedOk && (!nearer || saved.z >= nearer.z - 1)) spot = { x: saved.x, y: saved.y, z: saved.z };
    else spot = nearer;
    if (!spot) spot = findRespawnTile(race, r);
    if (!spot) spot = nearestSolid(race, fallX, fallZ);
    if (!spot) spot = crownStand(race, r);
    if (!spot && !r.useAI && (race.kind === "gate" || race.kind === "ship")) spot = nearestRescue(race, fallX, fallZ);
    if (!spot) return;
    if (spot.z > fallZ + 0.25) {
      const back = behindFall(race, fallX, fallZ);
      spot = back || spot;
    }
    if (spot.z > fallZ + ONE_PAD) spot = firstAhead(race, fallX, fallZ) || spot;
    const under = groundAt(race.course, spot.x, spot.z);
    if (!under || under.fragile) {
      const solid = nearestSolid(race, spot.x, spot.z);
      if (solid) spot = solid;
    } else spot = { x: spot.x, y: under.y, z: spot.z };
    spot = clampBeforeGate(race, fallZ, spot);
    if (r.isPlayer && r.sliding <= 0) {
      const next = clampBeforeDive(race, spot, { x: fallX, z: fallZ });
      if (next && spot && next.z < spot.z - 0.5 && next.z <= fallZ + 0.4) next.diveHold = true;
      if (next && next.z <= fallZ + ONE_PAD) spot = next;
    }
  }
  const diveHold = !!(spot && spot.diveHold);
  if (spot) delete spot.diveHold;
  if (!diveHold) spot = stableRespawn(race, spot, fallZ + (onRing ? 1.2 : 0.25));
  const fellFar = race.collapseZ != null && fallZ > race.collapseZ + 12;
  const aheadSkip = spot && spot.z > fallZ + ONE_PAD;
  const illegal = !diveHold && (!spot || !groundAt(race.course, spot.x, spot.z) || aheadSkip || (fellFar && spot.z < race.collapseZ + 4));
  if (illegal) spot = behindFall(race, fallX, fallZ) || firstAhead(race, fallX, fallZ);
  if (spot && !groundAt(race.course, spot.x, spot.z)) spot = behindFall(race, fallX, fallZ) || firstAhead(race, fallX, fallZ);
  if (!r.useAI && (race.kind === "gate" || race.kind === "ship")) {
    const foot = spot && groundAt(race.course, spot.x, spot.z);
    const dying = !foot || (foot.chunk && foot.chunk.state !== "solid");
    if (dying) {
      const near = nearestRescue(race, fallX, fallZ);
      if (near) spot = near;
    }
  }
  if (!spot || !groundAt(race.course, spot.x, spot.z)) spot = crownStand(race, r);
  if (!spot || !groundAt(race.course, spot.x, spot.z)) return;
  r.pos.x = spot.x;
  r.pos.y = spot.y + 0.2;
  r.pos.z = spot.z;
  r.vel.x = 0;
  r.vel.y = 0;
  r.vel.z = 0;
  r.grounded = true;
  r.platformId = null;
  r.flail = 0;
  r.invuln = 0.85;
  r.controlLock = 0;
  r.lockAge = 0;
  r.airStuck = 0;
  r.stallT = 0;
  r.sliding = 0;
  r.diving = false;
  r.wasDiving = false;
  if (groundAt(race.course, spot.x, spot.z)) {
    r.lastSafe = { x: spot.x, y: spot.y, z: spot.z };
    if (!r.firmSafe || r.voidTries > 0) r.firmSafe = { x: spot.x, y: spot.y, z: spot.z };
  }
  r.rescue = 1.6;
  r.markX = spot.x;
  r.markZ = spot.z;
  r.dropping = false;
  r.offFloor = 0;
  r.whistleSent = false;
  r.whistleAt = null;
  r.muteFall = true;
  race.events.push({ t: "respawn", id: r.id, fade: r.isPlayer });
  if (r.isPlayer) {
    race.shake = Math.max(race.shake, 0.3);
    if (race.feel) {
      race.feel.falls++;
      pushMark(race.feel, spot.x, spot.z, "fall");
      r.jumpArm = 0;
    }
  }
}

function pound(race, r) {
  const cfg = race.cfg;
  for (const o of race.racers) {
    if (o === r || o.seated || o.invuln > 0) continue;
    const dx = o.pos.x - r.pos.x;
    const dz = o.pos.z - r.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < cfg.poundRadius && Math.abs(o.pos.y - r.pos.y) < 1.5) {
      const nx = d > 0.05 ? dx / d : 1;
      const nz = d > 0.05 ? dz / d : 0;
      o.vel.x += nx * cfg.poundPush;
      o.vel.z += nz * cfg.poundPush;
      o.vel.y = Math.max(o.vel.y, cfg.poundUp);
      o.grounded = false;
      o.flail = 0.35;
      o.ungroundT = 0.06;
    }
  }
  race.events.push({ t: "bump", id: r.id, big: true, x: r.pos.x, z: r.pos.z });
}

function resolveSolids(race, r) {
  const list = race.course.blockers;
  if (!list) return;
  const ship = race.course.ship;
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.startRail != null && race.startZ != null && Math.abs(race.startZ - b.startRail) > 4.5) continue;
    if (Math.abs(r.pos.y - b.y) > 2.2) continue;
    if (b.ship) {
      const door = r.pos.z - ship.z;
      const overlap = Math.hypot(r.pos.x - b.x, r.pos.z - b.z);
      if (door < -0.5 && door > -9 && overlap > b.r * 0.35) continue;
    }
    let dx = r.pos.x - b.x;
    let dz = r.pos.z - b.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= b.r || dist < 0.0001) continue;
    const nx = dx / dist;
    const nz = dz / dist;
    const push = b.r - dist;
    r.pos.x += nx * push;
    r.pos.z += nz * push;
    const into = r.vel.x * nx + r.vel.z * nz;
    if (into < 0) {
      r.vel.x -= nx * into;
      r.vel.z -= nz * into;
    }
  }
}

function steer(r, wishX, wishZ, dt, rate, maxSp, windX) {
  const mag = hypot(wishX, wishZ);
  const speed = maxSp * Math.min(1, mag);
  let dx = 0;
  let dz = 0;
  if (mag > 0.001) {
    dx = wishX / mag;
    dz = wishZ / mag;
  }
  const tx = dx * speed + (windX || 0);
  const tz = dz * speed;
  const dvx = tx - r.vel.x;
  const dvz = tz - r.vel.z;
  const dv = Math.hypot(dvx, dvz);
  const step = Math.min(dv, rate * dt);
  if (dv > 0.0001) {
    r.vel.x += (dvx / dv) * step;
    r.vel.z += (dvz / dv) * step;
  }
}

function shoveFree(race, r) {
  const list = race.course.blockers;
  if (!list) return;
  const ship = race.course.ship;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.startRail != null && race.startZ != null && Math.abs(race.startZ - b.startRail) > 4.5) continue;
      if (Math.abs(r.pos.y - b.y) > 2.4) continue;
      let dx = r.pos.x - b.x;
      let dz = r.pos.z - b.z;
      let dist = Math.hypot(dx, dz);
      if (dist >= b.r) continue;
      if (b.ship && ship) {
        const door = r.pos.z - ship.z;
        if (door < -0.2 && door > -9 && dist > b.r * 0.35) continue;
      }
      if (dist < 0.0001) {
        dx = 1;
        dz = 0.15;
        dist = Math.hypot(dx, dz);
      }
      const nx = dx / dist;
      const nz = dz / dist;
      const push = b.r - dist + 0.06;
      r.pos.x += nx * push;
      r.pos.z += nz * push;
      if (r.vel.x * nx + r.vel.z * nz < 0) {
        r.vel.x += nx * 2;
        r.vel.z += nz * 2;
      }
    }
  }
}

function integrate(race, r, wish, dt) {
  const cfg = race.cfg;
  const clip = r.isPlayer && !r.useAI && race.kind === "gate";
  if (clip && race.course) {
    race.course.collapseZ = race.collapseZ;
    race.course.collapseClip = true;
  }
  if (r.isPlayer && r.muteFall && r.endX != null && Math.hypot(r.pos.x - r.endX, r.pos.z - r.endZ) > 4) {
    r.muteFall = false;
    r.fallCued = false;
    r.whistleSent = false;
    r.fallCueT = null;
  }
  r.prevZ = r.pos.z;
  r.prevX = r.pos.x;
  r.prevY = r.pos.y;
  if (r.seated || r.eliminated) return;
  if (r.qualified) {
    r.pos.z += 2.4 * dt;
    r.vel.x *= 0.8;
    r.vel.z = 2.4;
    return;
  }
  ageLocks(r, dt);
  if (r.controlLock > 0) {
    r.controlLock -= dt;
    wish = { x: 0, z: 0, jump: false, dive: false };
  }
  if (r.invuln > 0) r.invuln -= dt;
  if (r.padCd > 0) r.padCd -= dt;
  if (r.bumpCd > 0) r.bumpCd -= dt;
  if (r.spinCd > 0) r.spinCd -= dt;
  if (r.diveCd > 0) r.diveCd -= dt;
  if (r.knockCd > 0) r.knockCd -= dt;
  if (r.flail > 0) r.flail -= dt;
  if (r.squash > 0) r.squash = Math.max(0, r.squash - dt * 3.2);

  if (r.grounded && r.platformId != null) {
    const p = race.platforms[r.platformId];
    if (p) {
      r.pos.x += p.x - p.prevX;
      r.pos.z += p.z - p.prevZ;
      if (p.axis === "spin") {
        const dx = r.pos.x - p.x;
        const dz = r.pos.z - p.z;
        r.vel.x += -dz * p.speed * dt * 5.5;
        r.vel.z += dx * p.speed * dt * 5.5;
      } else if (p.axis === "seesaw") {
        const face = p.face || 0;
        const slide = Math.sin(p.tilt || 0) * 9 * dt;
        r.vel.x += Math.cos(face) * slide;
        r.vel.z += Math.sin(face) * slide;
      }
    }
  }

  if (r.grounded) r.coyote = cfg.coyoteTime;
  else r.coyote = Math.max(0, r.coyote - dt);
  if (wish.jump) r.buffer = cfg.jumpBuffer;
  else r.buffer = Math.max(0, r.buffer - dt);

  let gateDive = false;
  if (wish.dive && r.grounded && race.sweepers) {
    for (let i = 0; i < race.sweepers.length; i++) {
      const sw = race.sweepers[i];
      if (!sw.gateBar) continue;
      const dz = sw.z - r.pos.z;
      if (dz > -1 && dz < 7) gateDive = true;
    }
  }
  if (wish.dive && r.grounded && race.course && race.course.holes) {
    for (let i = 0; i < race.course.holes.length; i++) {
      const h = race.course.holes[i];
      if (!h.dive) continue;
      const dz = h.z - r.pos.z;
      if (dz > -1 && dz < 8) gateDive = true;
    }
  }
  if (wish.dive && (r.diveCd <= 0 || gateDive)) {
    const mag = hypot(wish.x, wish.z);
    if (mag > 0.15) {
      r.dashX = wish.x / mag;
      r.dashZ = wish.z / mag;
    } else {
      r.dashX = Math.sin(r.yaw);
      r.dashZ = Math.cos(r.yaw);
    }
    if (r.grounded) {
      r.sliding = cfg.diveDashTime;
      r.diveCd = cfg.diveCooldown;
      if (wish.jump) r.buffer = Math.max(r.buffer, cfg.diveDashTime + 0.08);
      race.events.push({ t: "dive", id: r.id });
    } else {
      r.vel.y = -cfg.diveFall;
      r.diving = true;
      r.wasDiving = true;
      r.diveCd = cfg.diveCooldown;
      r.grounded = false;
      race.events.push({ t: "dive", id: r.id });
    }
  }

  const wind = inWind(race, r);
  const windX = wind ? wind.ax * cfg.windPush * (race.windMul || 1) : 0;
  const rate = r.controlLock > 0 ? 8 : r.onIce ? (hypot(wish.x, wish.z) > 0.1 ? cfg.iceAccel : cfg.iceFriction) : (hypot(wish.x, wish.z) > 0.08 ? cfg.accel : cfg.friction);
  let maxSp = cfg.maxSpeed * bandSpeed(race, r);
  if (race.kind === "crown" && race.crown && race.crown.holder === r.id) maxSp *= r.isPlayer ? 0.86 : 0.68;

  if (r.sliding > 0) {
    r.sliding -= dt;
    const dashScale = !r.isPlayer && race.planetN === 1 && !race.shipRound && !cfg.quick ? 0.5 : 1;
    r.vel.x = r.dashX * cfg.diveDashSpeed * dashScale;
    r.vel.z = r.dashZ * cfg.diveDashSpeed * dashScale;
    // A little steering so the slide is not a blind commit.
    r.vel.x += wish.x * 10 * dt;
    r.vel.z += wish.z * 10 * dt;
  } else if (r.grounded) {
    steer(r, wish.x, wish.z, dt, rate, maxSp, windX);
    if (r.groundTile && r.groundTile.conveyX) r.vel.x += r.groundTile.conveyX * dt;
  } else {
    r.vel.x += wish.x * cfg.airAccel * dt + windX * dt * 0.6;
    r.vel.z += wish.z * cfg.airAccel * dt;
    const pace = !r.isPlayer && race.planetN === 1 && !race.shipRound && !cfg.quick ? 0.5 : 1;
    const cap = r.diving ? cfg.diveDashSpeed * pace : r.boost > 0 ? (cfg.padForward + maxSp) * pace : maxSp * 1.18;
    if (r.boost > 0) r.boost -= dt;
    const h = hypot(r.vel.x, r.vel.z);
    if (h > cap) {
      r.vel.x *= cap / h;
      r.vel.z *= cap / h;
    }
  }

  let jumped = false;
  if (r.buffer > 0 && r.ungroundT <= 0 && (r.grounded || r.coyote > 0) && r.sliding <= 0) {
    r.vel.y = cfg.jumpVel;
    r.grounded = false;
    r.platformId = null;
    r.coyote = 0;
    r.buffer = 0;
    r.ungroundT = cfg.ungroundTime;
    jumped = true;
    race.events.push({ t: "jump", id: r.id });
    if (r.isPlayer && race.feel) {
      r.jumpArm = race.time;
      race.feel.jumps++;
    }
  }

  let g = cfg.gravity;
  if (r.vel.y < 0) g *= cfg.fallGravityMul;
  r.vel.y -= g * dt;
  if (r.vel.y < -cfg.maxFallSpeed) r.vel.y = -cfg.maxFallSpeed;
  r.vel.x = clamp(r.vel.x, -24, 24);
  r.vel.z = clamp(r.vel.z, -24, 24);
  if (r.ungroundT > 0) r.ungroundT -= dt;

  if (r.canGlide > 0) {
    r.canGlide -= dt;
    if (!r.grounded && wish.holdJump && r.vel.y < 2) {
      r.vel.y = Math.max(r.vel.y, -3.2);
      r.vel.y += 11 * dt;
      if (!r.glided) {
        r.glided = true;
        race.events.push({ t: "glide", id: r.id });
      }
    }
  }
  if (r.grounded) r.glided = false;
  if (r.grabT > 0) r.grabT -= dt;
  if (wish.grab && r.grabT <= 0) {
    tryGrab(race, r);
    r.grabT = 0.4;
  }
  if (race.kind === "crown" && (r.sliding > 0 || r.diving)) stealCrown(race, r);

  const wasGrounded = r.grounded;
  const prevX = r.pos.x;
  const prevZ = r.pos.z;
  const speedBefore = hypot(r.vel.x, r.vel.z);
  const intoX = r.vel.x;
  const intoZ = r.vel.z;
  const travel = Math.hypot(r.vel.x, r.vel.z) * dt;
  const slices = Math.max(1, Math.min(4, Math.ceil(travel / 0.42)));
  const hdt = dt / slices;
  for (let slice = 0; slice < slices; slice++) {
    r.pos.x += r.vel.x * hdt;
    r.pos.z += r.vel.z * hdt;
    resolveSolids(race, r);
    if (wasGrounded) keepOnRim(race, r);
    if (r.isPlayer && r.sliding <= 0 && !r.diving) {
      const holes = (race.course && race.course.holes) || [];
      for (let hi = 0; hi < holes.length; hi++) {
        const h = holes[hi];
        if (!h.dive) continue;
        if (Math.abs(r.pos.x - h.x) > h.rx + 2) continue;
        const lip = h.z - h.rz;
        if (r.pos.z > lip && prevZ < lip + 0.4) {
          r.pos.z = lip - 0.5;
          r.vel.z = Math.min(0, r.vel.z);
        }
      }
    }
  }
  const speedAfter = hypot(r.vel.x, r.vel.z);
  if (r.isPlayer && race.feel && r.grounded && r.sliding <= 0) {
    const wishMag = hypot(wish.x, wish.z);
    const along = wishMag > 0.2 && speedBefore > 0 ? (wish.x * intoX + wish.z * intoZ) / (wishMag * speedBefore) : 0;
    const hitRecently = r.hitAt != null && race.time - r.hitAt < 0.25;
    if (isSnag(speedBefore, speedAfter, along, hitRecently)) {
      race.feel.snags++;
      pushMark(race.feel, r.pos.x, r.pos.z, "snag");
    }
  }
  if (r.isPlayer && race.feel) {
    const ahead = hazardAhead(race, r);
    if (ahead != null && ahead < 7) {
      if (r.warnT == null) r.warnT = race.time;
    } else if (ahead == null || ahead > 10) r.warnT = null;
  }
  const nextY = r.pos.y + r.vel.y * dt;

  if (r.ungroundT > 0 || jumped) {
    r.pos.y = nextY;
    r.grounded = false;
    r.platformId = null;
  } else {
    const gnd = sweepGround(race, r, r.pos.y, nextY);
    if (gnd && r.vel.y <= 0.85) {
      const impact = -r.vel.y;
      const wasAir = !r.grounded;
      r.pos.y = gnd.y;
      r.vel.y = 0;
      r.grounded = true;
      r.platformId = gnd.platformId;
      r.groundTile = gnd.tile;
      r.onIce = !!(gnd.tile && gnd.tile.ice);
      r.diving = false;
      if (wasAir && impact > 2.4) {
        r.squash = clamp(impact / 16, 0.12, 1);
        race.events.push({ t: "land", id: r.id, impact });
        if (r.wasDiving && impact > 8) pound(race, r);
      if (race.kind === "crown" && (r.sliding > 0 || r.wasDiving || r.diving)) stealCrown(race, r);
      }
      r.wasDiving = false;
      if (r.isPlayer && race.feel && r.jumpArm) {
        race.feel.lands++;
        r.jumpArm = 0;
      }
      if (gnd.tile && !gnd.tile.fragile && !gnd.tile.conveyX) {
        const spot = gnd.tile.ice
          ? { x: gnd.tile.px, y: gnd.y, z: gnd.tile.pz }
          : { x: gnd.tile.x, y: gnd.y, z: r.pos.z };
        r.lastSafe = spot;
        r.firmSafe = { x: spot.x, y: gnd.y, z: spot.z };
        r.voidTries = 0;
      }
      if (gnd.tile && gnd.tile.chunk && gnd.tile.state === "solid" && gnd.tile.fragile && !gnd.tile.chunk.stepped) {
        gnd.tile.chunk.stepped = true;
        gnd.tile.chunk.state = "cracking";
        gnd.tile.chunk.crackT = cfg.fragileCrack;
        gnd.tile.chunk.dirty = true;
        race.events.push({ t: "crack", x: gnd.tile.x, z: gnd.tile.z });
        r.hazardAt = race.time;
      }
      crackUnder(race, r);
    } else if (wasGrounded && r.pos.z < 50 && r.vel.y <= 0.6 && spotOnFloor(race, r.pos.x, r.pos.z)) {
      const tile = spotOnFloor(race, r.pos.x, r.pos.z);
      r.pos.y = tile.y;
      r.vel.y = 0;
      r.grounded = true;
      r.groundTile = tile;
    } else {
      r.pos.y = nextY;
      r.grounded = false;
      r.platformId = null;
      r.groundTile = null;
      r.onIce = false;
      if (r.isPlayer && race.feel && r.jumpArm && race.time - r.jumpArm > 0.35 && r.vel.y < -1) {
        const lip = sampleGround(race, r.pos.x, r.pos.z, r.pos.y + 0.2, r.pos.y);
        const tile = lip && lip.tile;
        if (tile && tile.rx && r.pos.y < lip.y - 0.9 && r.pos.y > lip.y - 2.2) {
          const nx = (r.pos.x - tile.px) / tile.rx;
          const nz = (r.pos.z - tile.pz) / tile.rz;
          if (nx * nx + nz * nz < 0.35) {
            race.feel.missed++;
            pushMark(race.feel, r.pos.x, r.pos.z, "miss");
            r.jumpArm = 0;
          }
        }
      }
    }
  }

  const cps = race.course.checkpoints;
  while (r.grounded && r.cp < cps.length - 1 && r.pos.z > cps[r.cp + 1].z - 1.5) {
    r.cp++;
    if (r.isPlayer) {
      race.events.push({ t: "checkpoint", name: cps[r.cp].name, time: race.time });
      (race.cpLog = race.cpLog || []).push({ name: cps[r.cp].name, time: +race.time.toFixed(2) });
    }
  }

  if (r.rescue > 0) r.rescue = Math.max(0, r.rescue - dt);
  const under = groundAt(race.course, r.pos.x, r.pos.z);
  const courseY = under ? under.y : (r.lastSafe ? r.lastSafe.y : 0);
  if (r.isPlayer && (race.kind === "gate" || race.kind === "ship") && race.phase === "race" && !r.seated && !r.qualified && !(r.rescue > 0)) {
    const floorY = under ? under.y : null;
    const standing = r.grounded && floorY != null && r.pos.y > floorY - 0.8;
    const unsupported = !standing && (floorY == null || r.pos.y < floorY - 0.45);
    if (standing) {
      r.stoodY = r.pos.y;
      r.offFloor = 0;
      r.groundHold = (r.groundHold || 0) + dt;
      if (r.groundHold > 0.4) {
        r.fallCued = false;
        r.dropping = false;
        r.whistleSent = false;
        r.fallCueT = null;
        r.whistleAt = null;
        r.muteFall = false;
      }
    } else if (unsupported) {
      if ((r.offFloor || 0) === 0 && Math.hypot(r.vel.x, r.vel.z) < 2.2) r.idleDrop = true;
      if ((r.offFloor || 0) === 0 && Math.hypot(r.vel.x, r.vel.z) >= 2.2) r.idleDrop = false;
      r.groundHold = 0;
      r.offFloor = (r.offFloor || 0) + dt;
      const lip = r.stoodY != null ? r.stoodY : courseY;
      const drop = lip - r.pos.y;
      const ahead = groundAt(race.course, r.pos.x + r.vel.x * 0.25, r.pos.z + Math.max(1.6, r.vel.z * 0.25));
      const landing = (under && under.y > r.pos.y - 10) || (ahead && ahead.y > r.pos.y - 10);
      if (!landing && !r.fallCued && (r.offFloor > 0.15 || drop > 2)) {
        r.fallCued = true;
        r.fallCueT = race.time;
        r.dropping = true;
        if (!r.muteFall && !r.whistleSent && !pullOnto(race, r, true)) {
          r.whistleSent = true;
          r.whistleAt = race.time;
          race.events.push({ t: "fall", id: r.id });
        }
      }
      const deep = !landing && (drop > 6 || r.offFloor > 1.5);
      const waited = r.fallCueT == null || race.time - r.fallCueT >= 0.4;
      if (deep && waited) missFooting(race, r);
    }
  }
  if (!(r.rescue > 0) && (r.pos.y < cfg.voidY || r.pos.y < courseY - 15)) {
    const holdCue = r.isPlayer && (race.kind === "gate" || race.kind === "ship") && r.fallCueT != null && race.time - r.fallCueT < 0.33 && r.pos.y > -28;
    if (!holdCue) missFooting(race, r);
  }
  const lava = race.course.lava;
  if (r.pos.z > lava.z0 && r.pos.z < lava.z1 && r.pos.x > lava.x0 && r.pos.x < lava.x1 && r.pos.y < race.lavaY + 0.2 && !r.seated) {
    missFooting(race, r);
  }

  const hsp = hypot(r.vel.x, r.vel.z);
  if (hsp > 0.7 && r.sliding <= 0) r.yaw = Math.atan2(r.vel.x, r.vel.z);
  else if (r.sliding > 0) r.yaw = Math.atan2(r.dashX, r.dashZ);
  if (wasGrounded && !r.grounded) r.fallFrom = r.pos.y;
  if (r.grounded && r.fallFrom != null) {
    const drop = r.fallFrom - r.pos.y;
    if (drop > 4.5 && !(r.lockImmune > 0)) {
      r.flail = 0.7;
      r.controlLock = Math.max(r.controlLock, 0.35);
    }
    r.fallFrom = null;
  }
  if (r.flailWas > 0 && r.flail <= 0) {
    const stand = groundAt(race.course, r.pos.x, r.pos.z);
    if (stand && Math.abs(r.pos.y - stand.y) < 1.4) {
      r.pos.y = stand.y;
      r.vel.y = 0;
      r.grounded = true;
    }
  }
  r.flailWas = r.flail;
  const supported = r.grounded || supportNear(race, r.pos.x, r.pos.z, r.pos.y);
  if (supported) r.airStuck = 0;
  else r.airStuck = (r.airStuck || 0) + dt;
  if (r.airStuck > 3) {
    const home = race.kind === "survival" && race.survival;
    const hx = home ? (race.survival.homeX == null ? race.survival.x : race.survival.homeX) : 0;
    const hz = home ? (race.survival.homeZ == null ? race.survival.z : race.survival.homeZ) : 0;
    const hr = home ? (race.survival.homeR || 8) : 0;
    const knocked = r.hitCause && race.time - (r.hazardAt || -99) < 1.2;
    const overHome = home && !r.isPlayer && (r.pos.x - hx) ** 2 + (r.pos.z - hz) ** 2 < hr * hr && !knocked;
    if (overHome) {
      const foot = groundAt(race.course, r.pos.x, r.pos.z);
      if (foot) {
        r.pos.y = foot.y;
        r.vel.y = 0;
        r.grounded = true;
        r.airStuck = 0;
      } else missFooting(race, r);
    } else {
      r.airStuck = 0;
      missFooting(race, r);
    }
  }
  shoveFree(race, r);
  if (r.isPlayer && !r.useAI && !(r.rescue > 0) && r.grounded && (race.kind === "gate" || race.kind === "ship") && race.collapseZ != null && r.pos.z < race.collapseZ + 4 && Math.hypot(r.vel.x, r.vel.z) < 2.2) {
    const hop = nearestRescue(race, r.pos.x, r.pos.z);
    if (hop && hop.z > r.pos.z + 0.4 && hop.z - r.pos.z <= 8.2 && !holeBetween(race.course, r.pos.z, hop.z, r.pos.x)) {
      r.pos.x = hop.x;
      r.pos.y = hop.y;
      r.pos.z = hop.z;
      r.vel.x = 0;
      r.vel.y = 0;
      r.vel.z = 0;
      r.grounded = true;
      r.lastSafe = { x: hop.x, y: hop.y, z: hop.z };
    }
  }
  if (r.isPlayer && r.idleDrop && !r.useAI && (race.kind === "gate" || race.kind === "ship") && r.rescue > 0 && !r.eliminated) {
    const held = groundAt(race.course, r.pos.x, r.pos.z);
    const sunk = !held || held.y < r.pos.y - 1.1 || holeBlocks(race, r.pos.x, r.pos.z) || blockedAt(race, r.pos.x, held ? held.y : r.pos.y, r.pos.z);
    if (sunk) {
      const spot = nearestRescue(race, r.pos.x, r.pos.z);
      const foot = spot && groundAt(race.course, spot.x, spot.z);
      if (foot && !holeBlocks(race, spot.x, spot.z)) {
        r.pos.x = spot.x;
        r.pos.y = foot.y;
        r.pos.z = spot.z;
        r.vel.x = 0;
        r.vel.y = 0;
        r.vel.z = 0;
        r.grounded = true;
      }
    }
  }
  noteTunnel(race, r);
  if (clip && race.course) race.course.collapseClip = false;
  r.endX = r.pos.x;
  r.endZ = r.pos.z;
}

function noteTunnel(race, r) {
  if (!r.isPlayer || r.prevY == null || r.tunneled) return;
  const hits = floorsAt(race.course, r.pos.x, r.pos.z);
  for (let i = 0; i < hits.length; i++) {
    const tile = hits[i];
    if (!tile.rx || !tile.rz) continue;
    const nx = (r.pos.x - tile.px) / tile.rx;
    const nz = (r.pos.z - tile.pz) / tile.rz;
    if (nx * nx + nz * nz > 0.35) continue;
    if (r.prevY >= tile.y - 0.05 && r.pos.y < tile.y - 0.75) {
      r.tunneled = tile.y;
      return;
    }
  }
}

export function bandSpeed(race, r) {
  const base = (r.profile && r.profile.speed) || 1;
  if (!race || r.isPlayer || !race.cfg) return base;
  const cap = race.cfg.botSpeeds ? race.cfg.botSpeeds[0] : base;
  const pack = race.racers.filter((o) => o && !o.eliminated && !o.seated && !o.qualified);
  if (pack.length < 3) return Math.min(cap, base);
  const zs = pack.map((o) => o.pos.z).sort((a, b) => a - b);
  const mid = zs[Math.floor(zs.length / 2)];
  const gap = r.pos.z - mid;
  let mul = 1;
  if (gap < -6) mul = 1.14;
  else if (gap < -2) mul = 1.07;
  else if (gap > 8) mul = 0.88;
  else if (gap > 3.5) mul = 0.94;
  if (race.planetN === 1 && !race.shipRound && !race.cfg.quick) {
    mul = gap > 4 ? 0.76 : 0.8;
  }
  if (race.paceLeaders && (race.time || 0) > 0.8) {
    const limit = race.roundSeconds || 60;
    const half = limit * 0.82;
    const start = race.heatStart == null ? r.pos.z : race.heatStart;
    const end = (race.gate && race.gate.z) || race.finishZ || start + 80;
    const span = Math.max(10, end - start);
    const progress = Math.max(0, (r.pos.z - start) / span);
    const allowed = (race.time || 0) / half;
    if (progress > allowed + 0.04) {
      if (span < 120) mul *= 0.7;
      mul *= Math.max(0.48, allowed / Math.max(0.08, progress));
    }
  }
  return Math.min(cap, base * mul);
}

export function paceCollapse(startZ, endZ, seconds, delay, minSpeed) {
  const from = startZ - 8;
  const stop = endZ;
  const chase = Math.max(8, seconds - delay);
  const span = Math.max(0, stop - from);
  return {
    collapseZ: from,
    collapseStop: stop,
    collapseSpeed: Math.max(0.8, span / chase, minSpeed || 0),
  };
}

export function botWish(race, r, dt) {
  const empty = { x: 0, z: 0, jump: false, dive: false };
  if (r.wait > 0) {
    r.wait -= dt;
    return empty;
  }
  if (r.stumble > 0) {
    r.stumble -= dt;
    return empty;
  }
  const p = r.profile;
  if (race.rand() < p.mistake * dt) r.stumble = 0.18 + race.rand() * 0.28;

  const routes = race.course.routes;
  const wps = (routes && routes[r.routeId]) || race.course.waypoints;
  while (r.wp < wps.length - 1) {
    const w = wps[r.wp];
    const ddx = r.pos.x - w.x;
    const ddz = r.pos.z - w.z;
    if (ddx * ddx + ddz * ddz > 9) break;
    r.wp++;
  }
  let target = wps[Math.min(r.wp, wps.length - 1)];
  let heldCrown = false;
  let chaseHolder = null;
  if (race.kind === "crown" && race.crown) {
    const c = race.crown;
    ensureCrown(c, race);
    const holder = crownRacer(race);
    heldCrown = holder === r;
    chaseHolder = holder && holder !== r ? holder : null;
    const hx = c.homeX;
    const hz = c.homeZ;
    if (heldCrown) {
      const spin = race.time * 0.55 + r.id;
      const ring = Math.min(4.2, (c.arena || 14) * 0.28);
      target = { x: hx + Math.cos(spin) * ring, z: hz + Math.sin(spin) * ring, y: r.pos.y, gap: false };
    } else if (chaseHolder) {
      target = { x: chaseHolder.pos.x, z: chaseHolder.pos.z, y: chaseHolder.pos.y, gap: false };
    } else {
      target = { x: c.px, z: c.pz, y: c.py || c.homeY || target.y, gap: false };
    }
  } else if (race.shipRound && race.course.ship && target.z > race.course.ship.z - 28) {
    const ship = race.course.ship;
    target = { x: ship.x, z: ship.z - 4, y: ship.y, gap: false };
  } else if (race.kind === "gate" && race.gate && race.gate.z - r.pos.z < 22) {
    target = { x: race.gate.x || 0, z: race.gate.z, y: race.gate.y || target.y, gap: false };
  } else if (race.kind === "survival" && race.survival) {
    const home = race.survival;
    const hx = home.homeX == null ? home.x : home.homeX;
    const hz = home.homeZ == null ? home.z : home.homeZ;
    const hr = home.homeR || 8;
    const knocked = r.hitCause && race.time - (r.hazardAt || -99) < 1.2;
    const orbit = knocked ? 0 : Math.min(2.4, hr * 0.28);
    target = {
      x: hx + Math.sin(race.time * 0.45 + r.id) * orbit,
      z: hz + Math.cos(race.time * 0.38 + r.id) * orbit,
      y: r.pos.y,
      gap: false,
    };
  } else if (race.kind === "survival") {
    const wobble = Math.sin(race.time * 0.6 + r.id) * 1.1;
    target = { x: ((r.id % 4) - 1.5) * 2.1 + wobble, z: r.pos.z, y: r.pos.y, gap: false };
  }
  const lane = race.kind === "crown" || heldCrown ? 0 : (r.lane == null ? ((r.id % 5) - 2) * 0.85 : r.lane);
  const spread = r.pos.y > 5.5 ? lane * 0.55 : lane;
  let tx = target.x + spread;
  if (target.gap) tx = target.x;
  if (!heldCrown) for (const pad of race.course.pads) {
    const nearTarget = (pad.x - target.x) ** 2 + (pad.z - target.z) ** 2 < 36;
    const nearMe = (pad.x - r.pos.x) ** 2 + (pad.z - r.pos.z) ** 2 < 49;
    if (nearTarget && nearMe && Math.abs(tx - pad.x) > 2.2) tx = pad.x + Math.max(-1.1, Math.min(1.1, lane * 0.35));
  }
  let tz = target.z;
  let ty = target.y;
  if (race.kind !== "crown" && target.z - r.pos.z > 6) {
    let best = null;
    let bd = 1e9;
    for (const plat of race.platforms) {
      if (plat.kind !== "ferry") continue;
      if (plat.z < r.pos.z + 0.5 || plat.z > target.z + 1) continue;
      const d = plat.z - r.pos.z;
      if (d < bd) {
        bd = d;
        best = plat;
      }
    }
    if (best) {
      tx = best.x;
      tz = best.z;
      ty = best.y;
    }
  }

  // Stay near the path center when something shoves you.
  let dx = tx - r.pos.x;
  let dz = tz - r.pos.z;
  if (inWind(race, r)) dx -= 2.4 * p.skill;

  const prefer = r.laneSign || 1;
  const dodgeOf = (salt) => {
    if (race.planetN !== 1 || race.cfg.quick) return p.skill;
    const bucket = Math.floor((race.time || 0) * 2);
    const n = (r.id * 13 + salt + bucket * 7) % 10;
    return n < 8 ? p.skill * 0.05 : p.skill * 0.4;
  };
  for (const s of race.spinners) {
    const dzs = s.z - r.pos.z;
    if (dzs > -0.2 && dzs < 7 && Math.abs(s.x - r.pos.x) < 2.2) {
      const side = Math.abs(r.pos.x - s.x) > 1.5 ? (r.pos.x >= s.x ? 1 : -1) : prefer;
      dx += side * 3.2 * dodgeOf(1);
    }
  }
  for (const sw of race.sweepers) {
    const dzs = sw.z - r.pos.z;
    if (dzs > 0.3 && dzs < 6 && Math.abs(sw.x - r.pos.x) < 1.6) {
      if (sw.full && p.skill > 0.4) {
        // Jump the low bar.
      } else {
        const side = Math.abs(r.pos.x - sw.x) > 1.5 ? (r.pos.x >= sw.x ? 1 : -1) : prefer;
        dx += side * 3 * dodgeOf(2);
      }
    }
  }
  for (const g of race.geysers) {
    if (!g.warn && !g.hot) continue;
    const dzg = g.z - r.pos.z;
    if (dzg > -0.5 && dzg < 7 && Math.abs(g.x - r.pos.x) < 2.4) {
      const side = Math.abs(r.pos.x - g.x) > 1.5 ? (r.pos.x >= g.x ? 1 : -1) : prefer;
      dx += side * 4.2 * dodgeOf(3);
    }
  }
  for (const roller of race.rollers) {
    if (Math.abs(roller.z - r.pos.z) < 3 && Math.abs(roller.x - r.pos.x) < 3) {
      dz += 2.5;
      dx += (r.pos.x >= roller.x ? 1 : -1) * 2;
    }
  }
  for (const pdl of race.pendulums || []) {
    const dzp = pdl.z - r.pos.z;
    const bobX = pdl.bobX == null ? pdl.x : pdl.bobX;
    if (dzp > -1 && dzp < 8 && Math.abs(bobX - r.pos.x) < 2.6) {
      const side = Math.abs(r.pos.x - bobX) > 1.5 ? (r.pos.x >= bobX ? 1 : -1) : prefer;
      dx += side * 3.6 * dodgeOf(4);
    }
  }
  if (!heldCrown) {
    for (const o of race.racers) {
      if (o === r || o.seated || o.eliminated) continue;
      const odx = r.pos.x - o.pos.x;
      const odz = r.pos.z - o.pos.z;
      const d2 = odx * odx + odz * odz;
      if (d2 < 1.6 && d2 > 0.04) dx += (odx / Math.sqrt(d2)) * 0.7;
    }
  }
  if (race.kind !== "survival" && r.pos.z < race.collapseZ + 7) dz += 4;

  const mag = Math.hypot(dx, dz) || 1;
  dx /= mag;
  dz /= mag;

  let jump = false;
  const ax = r.pos.x + dx * 1.05;
  const az = r.pos.z + dz * 1.05;
  const ahead = supportNear(race, ax, az, r.pos.y);
  if (r.grounded && !ahead) {
    const far = supportNear(race, r.pos.x + dx * 3.2, r.pos.z + dz * 4.2, r.pos.y) || ty > r.pos.y - 0.4;
    if (far) jump = true;
    else dz *= 0.15;
  }
  if (r.grounded && ty > r.pos.y + 0.65 && Math.hypot(tx - r.pos.x, tz - r.pos.z) < 3.2) jump = true;

  let padNear = false;
  for (const pad of race.course.pads) {
    const dzp = pad.z - r.pos.z;
    if (dzp > -0.4 && dzp < 8 && Math.abs(pad.x - r.pos.x) < 2.2) padNear = true;
  }
  if (padNear) jump = false;

  for (const sw of race.sweepers) {
    if (!sw.full) continue;
    const dzs = sw.z - r.pos.z;
    if (r.grounded && dzs > 0.6 && dzs < 2.8) jump = true;
  }

  let grab = false;
  let dive = false;
  if (chaseHolder) {
    const cd = Math.hypot(chaseHolder.pos.x - r.pos.x, chaseHolder.pos.z - r.pos.z);
    if (cd < 2.2) grab = true;
    if (cd < 3.2 && cd > 1.05 && r.diveCd <= 0) dive = true;
  } else if (!heldCrown && race.kind !== "crown" && race.rand() < 0.45 * dt) {
    for (const o of race.racers) {
      if (o !== r && !o.seated && Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < 1.6) grab = true;
    }
  }
  for (const sw of race.sweepers) {
    if (!sw.gateBar) continue;
    const dzg = sw.z - r.pos.z;
    if (dzg > 1.1 && dzg < 5.2 && r.grounded && r.diveCd <= 0) dive = true;
  }
  const holes = (race.course && race.course.holes) || [];
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    if (!h.dive) continue;
    const edge = h.z - h.rz - r.pos.z;
    if (edge > 2.2 && edge < 4.4 && r.grounded && r.diveCd <= 0) dive = true;
    if (edge > 0.2 && edge < 1.4 && r.grounded) jump = true;
  }
  const shelf = groundAt(race.course, r.pos.x, r.pos.z + 1.15);
  if (shelf && shelf.y > r.pos.y + 1.35 && shelf.y < r.pos.y + 2.15) grab = true;
  const flat = Math.abs((ty || r.pos.y) - r.pos.y) < 0.45;
  let nearGate = false;
  for (let gi = 0; gi < race.sweepers.length; gi++) {
    const sw = race.sweepers[gi];
    if (sw.gateBar && sw.z - r.pos.z > 0 && sw.z - r.pos.z < 8) nearGate = true;
  }
  if (race.kind !== "crown" && !nearGate && !heldCrown && r.grounded && flat && dz > 0.55 && r.diveCd <= 0 && race.rand() < 0.22 * dt * (p.skill || 0.5)) dive = true;
  return { x: dx, z: dz, jump, dive, grab };
}

function separate(race) {
  const cfg = race.cfg;
  const list = race.racers;
  const min = cfg.bodyRadius * 1.7;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.seated || a.eliminated || a.qualified) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.seated || b.eliminated || b.qualified) continue;
      let dx = b.pos.x - a.pos.x;
      let dz = b.pos.z - a.pos.z;
      const dy = Math.abs(a.pos.y - b.pos.y);
      if (dy > 1.3) continue;
      let d = Math.hypot(dx, dz);
      if (d < 0.0008) {
        dx = (i % 2 ? 1 : -1);
        dz = 0.35;
        d = Math.hypot(dx, dz);
      }
      if (d >= min) continue;
      const nx = dx / d;
      const nz = dz / d;
      const push = (min - d) * 0.35;
      const player = a.isPlayer ? a : b.isPlayer ? b : null;
      if (player) {
        const other = player === a ? b : a;
        const side = player === a ? 1 : -1;
        const driving = Math.hypot(player.vel.x, player.vel.z) > 1.2;
        other.pos.x += nx * side * push;
        other.pos.z += nz * side * push;
        if (driving) {
          player.pos.x -= nx * side * push * 0.08;
          player.pos.z -= nz * side * push * 0.08;
        }
        const slip = -nz * side;
        const slipZ = nx * side;
        other.vel.x += slip * 0.7;
        other.vel.z += slipZ * 0.7;
        continue;
      }
      if (a.invuln <= 0) {
        a.pos.x -= nx * push;
        a.pos.z -= nz * push;
      }
      if (b.invuln <= 0) {
        b.pos.x += nx * push;
        b.pos.z += nz * push;
      }
      const rel = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
      if (rel > 6 && a.bumpCd <= 0 && b.bumpCd <= 0 && a.invuln <= 0 && b.invuln <= 0) {
        a.vel.x -= nx * cfg.bumpPush * 0.45;
        a.vel.z -= nz * cfg.bumpPush * 0.45;
        b.vel.x += nx * cfg.bumpPush * 0.45;
        b.vel.z += nz * cfg.bumpPush * 0.45;
        a.bumpCd = cfg.bumpCooldown;
        b.bumpCd = cfg.bumpCooldown;
        const who = a.isPlayer ? a.id : b.isPlayer ? b.id : a.id;
        race.events.push({ t: "bump", id: who, x: (a.pos.x + b.pos.x) * 0.5, z: (a.pos.z + b.pos.z) * 0.5 });
      }
    }
  }
}

const TELEGRAPH = 0.55;

function armHazard(race, r, hazard) {
  if (hazard.armedAt == null) hazard.armedAt = race.time;
  const age = race.time - hazard.armedAt;
  hazard.glow = Math.max(hazard.glow || 0, Math.min(1, age / TELEGRAPH));
  if (r.isPlayer && (race.player.warnT == null || hazard.armedAt < race.player.warnT)) race.player.warnT = hazard.armedAt;
  return age >= TELEGRAPH;
}

function hazardShown(race, kind, hazard) {
  if (hazard && hazard.gateBar) return true;
  if (hazard && hazard.arena) return race.kind === "crown";
  const planetN = race.planetN || 1;
  if (kind === "bumper" || kind === "sweeper") return planetN === 1;
  return true;
}

function hazards(race, dt) {
  const cfg = race.cfg;
  for (const s of race.spinners) s.angle += s.spin * dt;

  for (const b of race.course.bumpers) {
    if (!hazardShown(race, "bumper", b)) {
      b.glow = 0;
      b.armedAt = null;
      continue;
    }
    b.glow = 0;
    let crowded = false;
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      const dx = r.pos.x - b.x;
      const dz = r.pos.z - b.z;
      if (Math.hypot(dx, dz) < cfg.bumperRadius + 4.2 && Math.abs(r.pos.y - b.y) < 2.2) crowded = true;
    }
    if (!crowded) b.armedAt = null;
    for (const r of race.racers) {
      if (r.seated || r.bumpCd > 0 || r.invuln > 0) continue;
      const dx = r.pos.x - b.x;
      const dz = r.pos.z - b.z;
      const d = Math.hypot(dx, dz);
      if (d < cfg.bumperRadius + 4.2 && Math.abs(r.pos.y - b.y) < 2.2) armHazard(race, r, b);
      if (d < cfg.bumperRadius + 0.55 && Math.abs(r.pos.y - b.y) < 1.6 && b.armedAt != null && race.time - b.armedAt >= TELEGRAPH) {
        const nx = d > 0.05 ? dx / d : 1;
        const nz = d > 0.05 ? dz / d : 0;
        r.vel.x = nx * cfg.bumperPush;
        r.vel.z = nz * cfg.bumperPush;
        r.vel.y = Math.max(r.vel.y, cfg.bumperUp);
        r.grounded = false;
        r.ungroundT = 0.08;
        r.flail = 0.4;
        r.bumpCd = cfg.bumperCooldown;
        r.controlLock = Math.max(r.controlLock, 0.12);
        r.hazardAt = race.time;
        r.hitCause = "bump";
        race.events.push({ t: "bump", id: r.id, big: true, obstacle: true, x: r.pos.x, z: r.pos.z, cause: "bump" });
        if (r.isPlayer) race.shake = Math.max(race.shake, 0.28);
      }
    }
  }

  for (const s of race.spinners) {
    s.glow = 0;
    let close = false;
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      if (Math.hypot(r.pos.x - s.x, r.pos.z - s.z) < (s.len || cfg.spinnerLength) + 2.4 && Math.abs(r.pos.y - s.y) < 2.2) {
        close = true;
        armHazard(race, r, s);
      }
    }
    if (!close) s.armedAt = null;
    const c = Math.cos(s.angle);
    const sn = Math.sin(s.angle);
    const arm = s.len || cfg.spinnerLength;
    const hx = c * arm;
    const hz = sn * arm;
    const ax = s.x - hx;
    const az = s.z - hz;
    const bx = s.x + hx;
    const bz = s.z + hz;
    const sx = bx - ax;
    const sz = bz - az;
    const sl = sx * sx + sz * sz || 1;
    for (const r of race.racers) {
      if (r.seated || r.spinCd > 0 || r.invuln > 0 || r.sliding > 0) continue;
      const feet = r.pos.y - s.y;
      if (feet < cfg.spinnerMinY || feet > cfg.spinnerMaxY) continue;
      let t = ((r.pos.x - ax) * sx + (r.pos.z - az) * sz) / sl;
      t = clamp(t, 0, 1);
      const px = ax + sx * t;
      const pz = az + sz * t;
      const dx = r.pos.x - px;
      const dz = r.pos.z - pz;
      if (dx * dx + dz * dz > cfg.spinnerHit * cfg.spinnerHit) continue;
      if (s.armedAt == null || race.time - s.armedAt < TELEGRAPH) {
        armHazard(race, r, s);
        continue;
      }
      const tx = -sn;
      const tz = c;
      const side = Math.sign((r.pos.x - s.x) * tx + (r.pos.z - s.z) * tz) || 1;
      knock(race, r, tx * side * cfg.spinnerPush, tz * side * cfg.spinnerPush, cfg.spinnerUp);
      r.spinCd = cfg.spinnerCooldown;
    }
  }

  for (const pad of race.course.pads) {
    for (const r of race.racers) {
      if (r.seated || r.padCd > 0) continue;
      const dx = r.pos.x - pad.x;
      const dz = r.pos.z - pad.z;
      if (dx * dx + dz * dz > cfg.padRadius * cfg.padRadius) continue;
      const dy = r.pos.y - pad.y;
      if (dy > 1.35 || dy < -3.4) continue;
      const face = pad.face != null ? pad.face : hypot(r.vel.x, r.vel.z) > 0.4 ? Math.atan2(r.vel.x, r.vel.z) : 0;
      r.vel.y = cfg.padUp;
      const padPace = !r.isPlayer && race.planetN === 1 && !race.shipRound && !cfg.quick ? 0.5 : 1;
      r.vel.x = Math.sin(face) * cfg.padForward * padPace;
      r.vel.z = Math.cos(face) * cfg.padForward * padPace;
      r.grounded = false;
      r.platformId = null;
      r.ungroundT = 0.12;
      r.padCd = cfg.padCooldown;
      r.boost = 1.15;
      r.canGlide = 2.4;
      r.glided = false;
      pad.pulse = 0.28;
      race.events.push({ t: "jump", id: r.id, pad: true });
    }
  }

  for (const g of race.geysers) {
    g.t += dt;
    const cycle = g.t % g.period;
    g.warn = cycle > g.period - 0.7 && cycle < g.period - 0.18;
    g.hot = cycle >= g.period - 0.18 || cycle < 0.28;
    if (g.hot && !g.wasHot) {
      for (const r of race.racers) {
        if (r.seated) continue;
        const d = Math.hypot(r.pos.x - g.x, r.pos.z - g.z);
        if (d < g.radius + 0.3 && Math.abs(r.pos.y - g.y) < 1.3) {
          r.vel.y = Math.max(r.vel.y, 13);
          r.grounded = false;
          r.ungroundT = 0.1;
          r.flail = 0.3;
          race.events.push({ t: "geyser", id: r.id });
          if (r.isPlayer) race.shake = Math.max(race.shake, 0.2);
        }
      }
    }
    g.wasHot = g.hot;
  }

  for (const sw of race.sweepers) {
    if (!hazardShown(race, "sweeper", sw)) {
      sw.glow = 0;
      sw.armedAt = null;
      continue;
    }
    const nextX = sw.originX + Math.sin(race.time * sw.speed + sw.z) * sw.amp;
    sw.x = nextX;
    let threaten = false;
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      if (Math.abs(r.pos.z - sw.z) < 3.2 && Math.abs(r.pos.x - nextX) < (sw.halfLen || 3.2) + 1) threaten = true;
    }
    if (threaten) {
      if (sw.armedAt == null) sw.armedAt = race.time;
      sw.glow = Math.min(1, (race.time - sw.armedAt) / TELEGRAPH);
      if (race.player && Math.abs(race.player.pos.z - sw.z) < 3.2) {
        if (race.player.warnT == null || sw.armedAt < race.player.warnT) race.player.warnT = sw.armedAt;
      }
    } else {
      sw.armedAt = null;
      sw.glow = 0;
    }
    const bar = sw.halfLen || 3.2;
    for (const r of race.racers) {
      if (r.seated) continue;
      if (sw.gateBar) {
        if (race.kind !== "gate") continue;
        const dz = sw.z - r.pos.z;
        if (dz <= -1.6) r.gateSlide = false;
        if (dz > -1.6 && dz < 7 && (r.sliding > 0 || r.diving)) r.gateSlide = true;
        if (r.gateSlide && dz > -1.6 && dz < 8) {
          r.sliding = Math.max(r.sliding, 0.12);
          r.diving = false;
          continue;
        }
        if (dz > 0 && dz < 2.6 && Math.abs(r.pos.x - sw.x) < bar + 0.35 && r.pos.y < sw.y + 0.95) {
          r.vel.x = 0;
          r.vel.y = Math.min(r.vel.y, 0);
          r.vel.z = -6;
          r.pos.z = sw.z - 3.2;
          r.grounded = true;
        }
        continue;
      }
      if (r.invuln > 0 || r.knockCd > 0) continue;
      if (sw.armedAt != null && race.time - sw.armedAt < TELEGRAPH) continue;
      if (Math.abs(r.pos.z - sw.z) > 1.15) continue;
      if (Math.abs(r.pos.x - sw.x) > bar + 0.35) continue;
      const bodyTop = r.pos.y + (r.sliding > 0 ? cfg.slideHeight : 1.2);
      if (bodyTop < sw.y - 0.45) continue;
      if (r.pos.y > sw.y + 0.55) continue;
      if (r.sliding > 0 && sw.height > 0.8) continue;
      const dir = Math.cos(race.time * sw.speed + sw.z) >= 0 ? 1 : -1;
      r.hitCause = "sweeper";
      knock(race, r, dir * 8, 3.5, 3.2);
    }
  }

  for (const pdl of race.pendulums) {
    const cycle = (race.time * pdl.speed + pdl.phase) % (Math.PI * 2);
    const hold = 0.72;
    let swingN;
    if (cycle < hold) swingN = 1;
    else swingN = Math.cos(((cycle - hold) / (Math.PI * 2 - hold)) * Math.PI * 2);
    const ang = swingN * pdl.amp;
    pdl.bobX = pdl.x + Math.sin(ang) * pdl.len;
    pdl.bobY = pdl.y - Math.cos(ang) * pdl.len;
    pdl.bobZ = pdl.z;
    const swing = Math.cos(race.time * pdl.speed + pdl.phase);
    let crowded = false;
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      const d = Math.hypot(r.pos.x - pdl.bobX, r.pos.z - pdl.bobZ);
      if (d < pdl.radius + 2.4 && Math.abs(r.pos.y + 0.7 - pdl.bobY) < 2.2) crowded = true;
    }
    if (!crowded) pdl.armedAt = null;
    for (const r of race.racers) {
      if (r.seated || r.invuln > 0) continue;
      const d = Math.hypot(r.pos.x - pdl.bobX, r.pos.z - pdl.bobZ);
      if (d < pdl.radius + 2.4 && Math.abs(r.pos.y + 0.7 - pdl.bobY) < 2.2) armHazard(race, r, pdl);
      if (d < pdl.radius + 0.85 && Math.abs(r.pos.y + 0.7 - pdl.bobY) < 1.35) {
        if (pdl.armedAt == null || race.time - pdl.armedAt < TELEGRAPH) continue;
        knock(race, r, swing * 9, 2, 3);
      }
    }
  }
}

function enemies(race, dt) {
  for (const roller of race.rollers) {
    roller.x += roller.dir * roller.speed * dt;
    roller.rot += dt * 2.4;
    if (roller.x > roller.x1) roller.dir = -1;
    if (roller.x < roller.x0) roller.dir = 1;
    for (const r of race.racers) {
      if (r.seated) continue;
      const d = Math.hypot(r.pos.x - roller.x, r.pos.z - roller.z);
      if (d < roller.radius + 3.2 && Math.abs(r.pos.y - roller.y) < 2) armHazard(race, r, roller);
      if (d < roller.radius + 0.55 && Math.abs(r.pos.y - roller.y) < 1.5 && roller.armedAt != null && race.time - roller.armedAt >= TELEGRAPH) {
        const nx = d > 0.05 ? (r.pos.x - roller.x) / d : roller.dir;
        knock(race, r, nx * 10 + roller.dir * 4, 2, 4.5);
      }
    }
  }

  for (const h of race.hoppers) {
    h.t += dt;
    if (!h.hopping && h.t > h.period) {
      if (h.armedAt == null) h.armedAt = race.time;
      h.glow = Math.min(1, (race.time - h.armedAt) / TELEGRAPH);
      if (race.player && race.player.warnT == null) race.player.warnT = h.armedAt;
      if (race.time - h.armedAt < TELEGRAPH) {
        h.glow = (race.time - h.armedAt) / TELEGRAPH;
      } else {
      h.t = 0;
      h.hopping = true;
      h.armedAt = race.time - TELEGRAPH;
      h.vy = 8;
      let tx = h.homeX + Math.sin(race.time) * 2.5;
      let tz = h.homeZ;
      let best = 12;
      for (const r of race.racers) {
        if (r.seated) continue;
        const d = Math.hypot(r.pos.x - h.x, r.pos.z - h.z);
        if (d < best) {
          best = d;
          tx = r.pos.x;
          tz = r.pos.z;
        }
      }
      const dx = tx - h.x;
      const dz = tz - h.z;
      const mag = Math.hypot(dx, dz) || 1;
      h.dirx = dx / mag;
      h.dirz = dz / mag;
      }
    }
    if (h.hopping) {
      h.vy -= 18 * dt;
      h.y += h.vy * dt;
      h.x += h.dirx * 4.2 * dt;
      h.z += h.dirz * 4.2 * dt;
      if (h.y <= h.homeY) {
        h.y = h.homeY;
        h.hopping = false;
        for (const r of race.racers) {
          if (r.seated) continue;
          const d = Math.hypot(r.pos.x - h.x, r.pos.z - h.z);
          if (d < h.radius + 2.8) armHazard(race, r, h);
          if (d < h.radius + 0.7 && Math.abs(r.pos.y - h.y) < 1.4) {
            const nx = d > 0.05 ? (r.pos.x - h.x) / d : 1;
            knock(race, r, nx * 9, 3, 5);
          }
        }
      }
    }
  }

  for (const f of race.flyers) {
    f.ang += dt * 0.85;
    f.x = f.cx + Math.sin(f.ang) * f.span;
    f.z = f.cz + Math.cos(f.ang) * f.span * 0.45;
    f.y = f.cy + Math.sin(f.ang * 2) * 0.7;
    for (const r of race.racers) {
      if (r.seated) continue;
      const d = Math.hypot(r.pos.x - f.x, r.pos.z - f.z);
      if (d < f.radius + 0.4 && Math.abs(r.pos.y + 0.8 - f.y) < 1.1) {
        knock(race, r, Math.cos(f.ang) * 8, Math.sin(f.ang) * 6, 3.4);
      }
    }
  }
}

function movePlatforms(race, dt) {
  for (const p of race.platforms) {
    p.prevX = p.x;
    p.prevZ = p.z;
    p.phase += dt * p.speed;
    if (p.axis === "x") p.x = p.originX + Math.sin(p.phase) * p.amp;
    else if (p.axis === "bob" || p.axis === "tilt") p.y = p.originY + Math.sin(p.phase) * p.amp;
    else if (p.axis === "seesaw") {
      let torque = 0;
      let weight = 0;
      const face = p.face || 0;
      for (const r of race.racers) {
        if (r.seated || r.eliminated || !r.grounded) continue;
        const dx = r.pos.x - p.x;
        const dz = r.pos.z - p.z;
        if (dx * dx + dz * dz > p.radius * p.radius) continue;
        if (Math.abs(r.pos.y - p.originY) > 1.8) continue;
        const along = dx * Math.cos(face) + dz * Math.sin(face);
        torque += Math.max(-1, Math.min(1, along / (p.radius * 0.65)));
        weight++;
      }
      const target = weight ? (torque / weight) * 0.62 : 0;
      p.tilt = (p.tilt || 0) + (target - (p.tilt || 0)) * Math.min(1, dt * 3.2);
      p.tilt = Math.max(-0.5, Math.min(0.5, p.tilt));
      p.y = p.originY;
    }
  }
}

function crownArenaChunk(race, chunk) {
  if (race.kind !== "crown" || !race.crown || chunk.gap) return false;
  const hz = race.crown.homeZ != null ? race.crown.homeZ : race.crown.z;
  if (hz == null) return false;
  const rad = 18;
  return chunk.z1 > hz - rad && chunk.z0 < hz + rad;
}

function updateCollapse(race, dt) {
  const cfg = race.cfg;
  if (race.course) {
    race.course.collapseZ = race.collapseZ;
    race.course.collapseClip = false;
  }
  if (race.time < cfg.collapseDelay) return;
  let stop = race.collapseStop != null ? race.collapseStop : race.course.ship.z - 18;
  if (race.kind === "crown" && race.crown) {
    const hz = race.crown.homeZ != null ? race.crown.homeZ : race.crown.z;
    if (hz != null) stop = Math.min(stop, hz - 19);
  }
  const hurry = race.roundSeconds ? 1 : 1 + Math.min(2.4, (race.time || 0) / 45);
  race.collapseZ += race.collapseSpeed * hurry * dt;
  if (race.collapseZ > stop) race.collapseZ = stop;
  race.lavaY = cfg.lavaStartY + race.time * cfg.lavaRisePerSec;
  for (const chunk of race.course.chunks) {
    if (chunk.zone === "ship" || chunk.gap || crownArenaChunk(race, chunk)) continue;
    if (chunk.keepFront && race.time < 6 && race.collapseZ < chunk.z1) continue;
    if (chunk.state === "solid") {
      const passed = race.kind === "survival" ? race.collapseZ > chunk.z1 - 1 : race.collapseZ > chunk.z0;
      if (passed) {
        chunk.state = "cracking";
        chunk.crackT = (cfg.crackTime + chunk.jitter * 0.35) * (race.planetN === 3 ? 0.62 : 1);
        chunk.dirty = true;
        const mid = (chunk.z0 + chunk.z1) * 0.5;
        if (Math.abs(race.player.pos.z - mid) < 18) race.events.push({ t: "crack", x: race.player.pos.x, z: mid });
      }
    } else if (chunk.state === "cracking") {
      chunk.crackT -= dt;
      chunk.dirty = true;
      if (chunk.crackT <= 0) {
        chunk.state = "falling";
        chunk.fallT = cfg.fallTime;
        race.events.push({ t: "drop", z: (chunk.z0 + chunk.z1) * 0.5 });
        const mid = (chunk.z0 + chunk.z1) * 0.5;
        const pz = race.player.pos.z - mid;
        if (pz * pz < 420) race.shake = Math.max(race.shake, 0.42);
      }
    } else if (chunk.state === "falling") {
      chunk.fallT -= dt;
      chunk.fallY -= (7 + chunk.jitter * 6) * hurry * dt;
      chunk.dirty = true;
      if (chunk.fallT <= 0) {
        chunk.state = "gone";
      }
    }
    if (chunk.ice) chunk.tilt = Math.sin(race.time * 1.35 + chunk.jitter * 8) * 0.22;
  }
}

function tryGrab(race, r) {
  if (race.kind === "crown" && stealCrown(race, r)) return;
  let best = null;
  let bd = 2.1;
  for (const o of race.racers) {
    if (o === r || o.seated || o.eliminated || o.qualified) continue;
    const d = Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z);
    if (d < bd && Math.abs(o.pos.y - r.pos.y) < 1.6) {
      bd = d;
      best = o;
    }
  }
  if (best) {
    let nearby = 0;
    for (const o of race.racers) {
      if (o !== r && Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < 2.4) nearby++;
    }
    const crowd = nearby >= 4;
    best.vel.x *= crowd ? 0.85 : 0.35;
    best.vel.z *= crowd ? 0.85 : 0.35;
    if (!crowd && best.lockImmune <= 0 && !best.isPlayer) {
      best.controlLock = Math.min(0.6, Math.max(best.controlLock, 0.25));
      best.flail = Math.min(0.6, Math.max(best.flail, 0.3));
    }
    best.pos.x += (r.pos.x - best.pos.x) * 0.2;
    best.pos.z += (r.pos.z - best.pos.z) * 0.2;
    race.events.push({ t: "grab", id: r.id });
    return;
  }
  const ax = r.pos.x + Math.sin(r.yaw) * 1.2;
  const az = r.pos.z + Math.cos(r.yaw) * 1.2;
  const ahead = groundAt(race.course, ax, az);
  if (ahead && ahead.y > r.pos.y + 0.45 && ahead.y < r.pos.y + 1.9) {
    r.pos.x = ax;
    r.pos.z = az;
    r.pos.y = ahead.y;
    r.vel.y = 3.2;
    r.grounded = true;
    race.events.push({ t: "grab", id: r.id, ledge: true });
    return;
  }
  for (const c of race.crates || []) {
    if (Math.hypot(c.x - r.pos.x, c.z - r.pos.z) < 1.8 && Math.abs(c.y - r.pos.y) < 2) {
      c.x += Math.sin(r.yaw) * 1.1;
      c.z += Math.cos(r.yaw) * 1.1;
      c.vx += Math.sin(r.yaw) * 4;
      c.vz += Math.cos(r.yaw) * 4;
      race.events.push({ t: "grab", id: r.id, prop: true });
      return;
    }
  }
}

function shoveCrates(race) {
  for (const c of race.crates || []) {
    c.vx *= 0.9;
    c.vz *= 0.9;
    c.x += c.vx * 0.016;
    c.z += c.vz * 0.016;
    const g = groundAt(race.course, c.x, c.z);
    if (g) c.y = g.y + 0.45;
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      const dx = c.x - r.pos.x;
      const dz = c.z - r.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.15 || d < 0.001 || Math.abs((c.y || 0) - r.pos.y) > 1.8) continue;
      const nx = dx / d;
      const nz = dz / d;
      c.vx += r.vel.x * 0.4 + nx * 1.5;
      c.vz += r.vel.z * 0.4 + nz * 1.5;
      c.x += nx * (1.15 - d);
      c.z += nz * (1.15 - d);
    }
  }
}

function hazardAhead(race, r) {
  let best = null;
  const groups = [race.course.bumpers, race.spinners, race.sweepers, race.pendulums, race.rollers, race.hoppers];
  for (let g = 0; g < groups.length; g++) {
    const list = groups[g];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      const dz = (o.z || 0) - r.pos.z;
      if (dz < -1 || dz > 16) continue;
      const d = Math.hypot((o.x || 0) - r.pos.x, dz);
      if (best == null || d < best) best = d;
    }
  }
  return best;
}

function notePlayerHits(race, from) {
  if (!race.feel) return;
  for (let i = from; i < race.events.length; i++) {
    const e = race.events[i];
    if (e.t !== "bump" || e.id !== race.player.id || !e.obstacle) continue;
    race.player.hitAt = race.time;
    const age = race.player.warnT == null ? null : race.time - race.player.warnT;
    if (isUnfair(age)) {
      race.feel.unfair++;
      pushMark(race.feel, race.player.pos.x, race.player.pos.z, "unfair");
    }
  }
}

function eliminate(race) {
  race.phase = "results";
  race.result = "out";
  race.player.seated = false;
  race.events.push({ t: "eliminated" });
  if (race.feel) {
    race.feel.dies++;
    pushMark(race.feel, race.player.pos.x, race.player.pos.z, "die");
  }
}

function inFinishGate(race, r) {
  if (r.pos.y < -6) return false;
  const g = race.gate;
  if (!g) return false;
  const halfW = g.rx || 4.5;
  const halfD = g.rz || 1.4;
  if (Math.abs(r.pos.x - g.x) > halfW) return false;
  if (Math.abs(r.pos.y - (g.y == null ? 0 : g.y)) > 2.8) return false;
  const prev = r.prevZ == null ? r.pos.z : r.prevZ;
  const crossed = prev < g.z && r.pos.z >= g.z - 0.15;
  const inSlab = r.pos.z >= g.z - halfD && r.pos.z <= g.z + halfD && prev < g.z;
  return crossed || inSlab;
}

function finishRound(race) {
  race.phase = "results";
  race.result = race.player.qualified ? "qualified" : "out";
  if (!race.player.qualified) race.player.seated = false;
  race.events.push({ t: race.player.qualified ? "roundwin" : "eliminated" });
}

function keepSurvivalBots(race) {
  if (race.kind !== "survival" || !race.survival) return;
  const s = race.survival;
  const hx = s.homeX == null ? s.x : s.homeX;
  const hz = s.homeZ == null ? s.z : s.homeZ;
  const hr = s.homeR || 8;
  for (const r of race.racers) {
    if (!r.useAI || r.eliminated || r.seated) continue;
    const dx0 = r.pos.x - hx;
    const dz0 = r.pos.z - hz;
    const dist0 = Math.hypot(dx0, dz0);
    const offArena = dist0 > hr * 0.98 || r.pos.y < (s.y || 0) - 1.2;
    const knockedOff = offArena && (r.hitCause === "sweeper" || r.hitCause === "tile" || r.hitCause === "bump");
    if (knockedOff) continue;
    const dx = r.pos.x - hx;
    const dz = r.pos.z - hz;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (dist < hr * 0.72) continue;
    const nx = dx / dist;
    const nz = dz / dist;
    const outward = r.vel.x * nx + r.vel.z * nz;
    if (outward > 0) {
      r.vel.x -= nx * outward;
      r.vel.z -= nz * outward;
    }
    if (dist > hr * 0.86) {
      r.pos.x = hx + nx * hr * 0.86;
      r.pos.z = hz + nz * hr * 0.86;
    }
    const foot = groundAt(race.course, r.pos.x, r.pos.z);
    if (foot && r.pos.y > foot.y + 2.4) {
      r.pos.y = foot.y;
      r.vel.y = 0;
      r.grounded = true;
      r.airStuck = 0;
    }
  }
}

function updateSurvival(race, dt) {
  if (race.kind !== "survival" || race.phase !== "race" || !race.survival) return;
  const s = race.survival;
  const grace = s.grace == null ? 8 : s.grace;
  if ((race.time || 0) < grace) {
    s.speed = s.baseSpeed || 0.7;
    s.angle += s.speed * dt;
    return;
  }
  const gear = 1 + Math.floor((race.time || 0) / 10);
  s.speed = 0.65 + gear * 0.4;
  s.angle += s.speed * dt;
  const hx = Math.cos(s.angle) * s.len;
  const hz = Math.sin(s.angle) * s.len;
  for (const r of race.racers) {
    if (r.eliminated || r.qualified || r.seated || r.invuln > 0 || r.knockCd > 0) continue;
    const px = r.pos.x - s.x;
    const pz = r.pos.z - s.z;
    const along = (px * hx + pz * hz) / (s.len * s.len || 1);
    const t = Math.max(-1, Math.min(1, along));
    const dx = px - hx * t;
    const dz = pz - hz * t;
    if (dx * dx + dz * dz > 1.15 * 1.15) continue;
    if (Math.abs(r.pos.y - s.y) > 1.7) continue;
    const mag = Math.hypot(px, pz) || 1;
    r.hitCause = "sweeper";
    const push = r.isPlayer ? 14 : 36;
    knock(race, r, (px / mag) * push, (pz / mag) * push, r.isPlayer ? 3.6 : 1.4);
    r.hazardAt = race.time;
  }
  if (s.nextDrop == null) s.nextDrop = 8;
  if (race.time < s.nextDrop) return;
  s.nextDrop += 7;
  const floors = race.course.floors || [];
  for (let i = 0; i < floors.length; i++) {
    const pad = floors[i];
    if (!pad.survivalTile) continue;
    const chunk = race.course.chunks[pad.chunk];
    if (!chunk || chunk.state !== "solid") continue;
    chunk.fragile = true;
    chunk.stepped = true;
    chunk.state = "cracking";
    chunk.crackT = 0.85;
    chunk.dirty = true;
    if (!s.pending) s.pending = [];
    s.pending.push({ x: pad.x, z: pad.z, rx: pad.rx + 0.2, rz: pad.rz + 0.2, at: race.time + 0.9 });
    for (const r of race.racers) {
      if (r.eliminated) continue;
      if (Math.hypot(r.pos.x - pad.x, r.pos.z - pad.z) < pad.rx + 0.4) {
      r.hazardAt = race.time;
      r.hitCause = "tile";
    }
    }
    break;
  }
  if (s.pending) {
    const holes = race.course.holes || (race.course.holes = []);
    s.pending = s.pending.filter((h) => {
      if (race.time < h.at) return true;
      holes.push(h);
      return false;
    });
  }
}

function checkSurvival(race) {
  if (race.kind !== "survival" || race.phase !== "race") return;
  for (const r of race.racers) {
    if (r.eliminated || r.qualified) continue;
    if (r.pos.z < race.collapseZ - 0.3) {
      const fresh = r.hitCause && race.time - (r.hazardAt || -99) < 2;
      const tagged = fresh && (r.hitCause === "sweeper" || r.hitCause === "tile" || r.hitCause === "bump");
      if (!r.isPlayer && race.survival && !tagged) continue;
      r.eliminated = true;
      r.fell = true;
      if (!race.fallCauses) race.fallCauses = [];
      race.fallCauses.push({ id: r.id, cause: r.hitCause, t: race.time, bot: !r.isPlayer });
      if (!race.fallers) race.fallers = [];
      if (r.isPlayer) {
        if (!race.fallers.includes("YOU")) race.fallers.push("YOU");
      } else race.fallers.push("BUDDY");
      race.events.push({ t: "fall", id: r.id });
    }
  }
  const alive = race.racers.filter((r) => !r.eliminated && !r.qualified);
  if (alive.length > race.qualifyN) return;
  if (alive.length === 0) {
    finishRound(race);
    return;
  }
  for (const r of alive) {
    r.qualified = true;
    race.qualCount++;
    if (!race.finishOrder) race.finishOrder = [];
    race.finishOrder.push(r.id);
    race.events.push({ t: "qualify", id: r.id });
  }
  finishRound(race);
}

function ensureCrown(c, race) {
  if (c.homeX == null) {
    c.homeX = c.x;
    c.homeZ = c.z;
    c.homeY = c.y || 0;
  }
  if (c.px == null) {
    c.px = c.homeX;
    c.pz = c.homeZ;
    c.py = c.homeY;
  }
  if (c.holder == null) c.holder = -1;
  if (c.need == null) c.need = race.cfg && race.cfg.quick ? 3.2 : 4.6;
  if (c.arena == null) c.arena = Math.max(12, (c.r || 2.2) + 12);
}

function crownRacer(race) {
  const c = race.crown;
  if (!c || c.holder == null || c.holder < 0) return null;
  const holder = race.racers.find((r) => r.id === c.holder);
  if (!holder || holder.eliminated || holder.qualified || holder.seated) return null;
  return holder;
}

function giveCrown(race, r, stolen) {
  const c = race.crown;
  const prev = c.holder;
  c.holder = r.id;
  c.immune = 1;
  race.crownHolder = r.id;
  if (stolen && prev !== r.id) {
    c.steals = (c.steals || 0) + 1;
    race.events.push({ t: "steal", id: r.id, from: prev });
  }
  if (r.isPlayer && prev !== r.id) race.events.push({ t: "crowngrab", id: r.id });
  if (stolen && prev === 0 && !r.isPlayer) race.events.push({ t: "crownlost", id: 0 });
}

function dropCrown(race, at) {
  const c = race.crown;
  if (!c) return;
  const prev = c.holder;
  ensureCrown(c, race);
  if (prev === 0) race.events.push({ t: "crownlost", id: 0 });
  c.holder = -1;
  race.crownHolder = -1;
  const x = at ? at.x : c.homeX;
  const z = at ? at.z : c.homeZ;
  const under = groundAt(race.course, x, z);
  if (under && !under.fragile) {
    c.px = x;
    c.pz = z;
    c.py = under.y;
  } else {
    c.px = c.homeX;
    c.pz = c.homeZ;
    c.py = c.homeY;
  }
  c.x = c.px;
  c.z = c.pz;
  c.y = c.py;
  c.immune = 0.25;
}

function stealCrown(race, r) {
  const c = race.crown;
  if (!c || race.kind !== "crown" || (c.immune || 0) > 0) return false;
  const holder = crownRacer(race);
  if (!holder || holder === r || r.eliminated || r.qualified) return false;
  const d = Math.hypot(holder.pos.x - r.pos.x, holder.pos.z - r.pos.z);
  if (d > 1.75 || Math.abs(holder.pos.y - r.pos.y) > 1.7) return false;
  giveCrown(race, r, true);
  return true;
}

function checkCrown(race, dt) {
  if (race.kind !== "crown" || race.phase !== "race" || !race.crown) return;
  const c = race.crown;
  ensureCrown(c, race);
  if (c.immune > 0) c.immune -= dt;
  let holder = crownRacer(race);
  if (c.holder >= 0 && !holder) dropCrown(race, null);
  if (!holder) {
    let best = null;
    let bd = 1.25;
    for (const r of race.racers) {
      if (r.eliminated || r.qualified || r.seated) continue;
      const d = Math.hypot(r.pos.x - c.px, r.pos.z - c.pz);
      if (d < bd && Math.abs(r.pos.y - (c.py || 0)) < 2.4) {
        bd = d;
        best = r;
      }
    }
    if (best && (c.immune || 0) <= 0) giveCrown(race, best, false);
    holder = crownRacer(race);
  }
  if (holder) {
    const hx = c.homeX;
    const hz = c.homeZ;
    const away = Math.hypot(holder.pos.x - hx, holder.pos.z - hz);
    if (away > (c.arena || 14) * 0.98 || holder.pos.y < (c.homeY || 0) - 2.4) {
      dropCrown(race, { x: hx, y: c.homeY, z: hz });
      holder = null;
    }
  }
  if (holder) {
    c.x = holder.pos.x;
    c.z = holder.pos.z;
    c.y = holder.pos.y + 1.65;
  } else {
    c.x = c.px;
    c.z = c.pz;
    c.y = c.py;
  }
  race.crownHolder = holder ? holder.id : -1;
  const need = c.need;
  let gainers = 0;
  for (const r of race.racers) {
    if (r.eliminated || r.qualified) continue;
    if (holder && r === holder) {
      r.crownT = (r.crownT || 0) + dt;
      gainers++;
      if (r.crownT >= need) {
        r.qualified = true;
        r.crownT = 0;
        race.qualCount++;
        if (!race.finishOrder) race.finishOrder = [];
        race.finishOrder.push(r.id);
        if (!race.qualTimes) race.qualTimes = [];
        race.qualTimes.push(race.time);
        race.events.push({ t: "qualify", id: r.id });
        dropCrown(race, r.pos);
        holder = null;
        race.crownHolder = -1;
      }
    }
  }
  race.crownGainers = gainers;
  if (race.crownGainMax == null || gainers > race.crownGainMax) race.crownGainMax = gainers;
  if (race.qualifyN > 0 && race.qualCount >= race.qualifyN) finishRound(race);
}

function bankFillCrown(race) {
  if (race.kind !== "crown" || race.qualCount >= race.qualifyN) return;
  const open = race.qualifyN - race.qualCount;
  const pool = race.racers.filter((r) => !r.qualified && !r.eliminated && !r.seated);
  pool.sort((a, b) => (b.crownT || 0) - (a.crownT || 0) || (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0) || a.id - b.id);
  let given = 0;
  for (let i = 0; i < pool.length && given < open; i++) {
    const r = pool[i];
    if ((r.crownT || 0) <= 0 && r.isPlayer) continue;
    r.qualified = true;
    race.qualCount++;
    if (!race.finishOrder) race.finishOrder = [];
    race.finishOrder.push(r.id);
    if (!race.qualTimes) race.qualTimes = [];
    race.qualTimes.push(race.time);
    race.events.push({ t: "qualify", id: r.id, bank: true });
    given++;
  }
}

function checkQualify(race) {
  if (race.shipRound || race.phase !== "race") return;
  if (race.kind === "survival" || race.kind === "crown") return;
  if (!race.gate && race.finishZ == null) return;
  const crossed = [];
  for (const r of race.racers) {
    if (r.qualified || r.eliminated || r.seated || r.rescue > 0) continue;
    if (!inFinishGate(race, r)) continue;
    crossed.push(r);
  }
  crossed.sort((a, b) => (b.pos.z - (b.prevZ || b.pos.z)) - (a.pos.z - (a.prevZ || a.pos.z)));
  for (const r of crossed) {
    if (race.qualifyN > 0 && race.qualCount >= race.qualifyN) break;
    r.crossedAt = race.time;
    r.qualified = true;
    race.qualCount++;
    if (!race.finishOrder) race.finishOrder = [];
    race.finishOrder.push(r.id);
    if (!race.qualTimes) race.qualTimes = [];
    race.qualTimes.push(race.time);
    race.events.push({ t: "qualify", id: r.id });
  }
  if (race.qualifyN > 0 && race.qualCount >= race.qualifyN) closeHeat(race);
}

function closeHeat(race) {
  race.closedBy = "full";
  for (const r of race.racers) {
    if (!r.qualified && !r.seated) r.eliminated = true;
  }
  race.events.push({ t: "heatfull" });
  finishRound(race);
}

function board(race) {
  if (!race.shipRound || race.seatsFilled >= race.cfg.seats) return;
  const ship = race.course.ship;
  const cfg = race.cfg;
  const ready = [];
  for (const r of race.racers) {
    if (r.seated || r.eliminated || !r.grounded) continue;
    const dx = r.pos.x - ship.x;
    const dz = r.pos.z - ship.z;
    if (Math.abs(dx) < cfg.boardHalfX && dz < cfg.boardZMax && dz > cfg.boardZMin && Math.abs(r.pos.y - ship.y) < 1.8) {
      ready.push({ r, d: dx * dx + dz * dz });
    }
  }
  ready.sort((a, b) => a.d - b.d || (a.r.isPlayer ? -1 : 1) - (b.r.isPlayer ? -1 : 1));
  for (const item of ready) {
    if (race.seatsFilled >= cfg.seats) break;
    const r = item.r;
    if (race.seats.indexOf(r.id) >= 0) continue;
    const seat = race.seatsFilled;
    race.seats[seat] = r.id;
    race.seatsFilled++;
    r.seated = true;
    r.seatIndex = seat;
    r.vel.x = r.vel.y = r.vel.z = 0;
    r.emote = "cheer";
    if (r.isPlayer) race.seatCine = 1.85;
    race.events.push({ t: "seat", id: r.id, seat, pop: true });
    if (race.seatsFilled === cfg.seats - 1 && !race.lastSeatEvent) {
      race.lastSeatEvent = true;
      race.events.push({ t: "lastseat" });
    }
  }
}

function beginLaunch(race) {
  if (!race.player.seated) {
    eliminate(race);
    return;
  }
  race.phase = "launch";
  race.launchT = 0;
  race.launchV = 1.5;
  race.seatCine = 0;
  race.result = "escaped";
  race.events.push({ t: "launch" });
  race.events.push({ t: "escaped", time: race.time });
  race.shake = 0.65;
}

function noteProgress(race, r, dt) {
  if (!r.useAI || r.seated || r.eliminated || r.qualified) return;
  if (r.markZ == null) {
    r.markX = r.pos.x;
    r.markZ = r.pos.z;
    r.stallT = 0;
    return;
  }
  const moved = Math.hypot(r.pos.x - r.markX, r.pos.z - r.markZ);
  if (moved > 1.25 || r.pos.z > r.markZ + 0.9) {
    r.stallT = 0;
    r.stallTries = 0;
    r.markX = r.pos.x;
    r.markZ = r.pos.z;
    return;
  }
  r.stallT = (r.stallT || 0) + dt;
  if (r.stallT < 3) return;
  r.stallT = 0;
  r.routeId = ((r.routeId || 0) + 1) % 3;
  r.wp = 0;
  const wps = (race.course.routes && race.course.routes[r.routeId]) || race.course.waypoints;
  while (r.wp < wps.length - 1 && wps[r.wp].z < r.pos.z + 1) r.wp++;
  r.stallTries = (r.stallTries || 0) + 1;
  r.markX = r.pos.x;
  r.markZ = r.pos.z;
  if (r.stallTries >= 2) {
    r.stallTries = 0;
    doRespawn(race, r);
  }
}

export function step(race, dt, input) {
  const cfg = race.cfg;
  if (race.events.length > 80) race.events.splice(0, race.events.length - 80);

  if (race.phase === "countdown") {
    race.countClock += dt;
    const cue = race.countClock < 1 ? 3 : race.countClock < 2 ? 2 : race.countClock < 3 ? 1 : 0;
    if (cue !== race.countCue) {
      race.countCue = cue;
      race.events.push({ t: cue === 0 ? "go" : "tick", n: cue });
    }
    if (race.countClock >= cfg.countdownBeats + cfg.goHold) {
      race.phase = "race";
      race.activated = true;
      race.time = 0;
    }
    return;
  }

  if (race.phase === "race") {
    const ev0 = race.events.length;
    race.activated = true;
    if (race.startZ == null && race.player) race.startZ = race.player.pos.z;
    if (race.course) race.course.activeStart = race.startZ;
    race.time += dt;
    if (race.seatCine > 0) race.seatCine -= dt;
    movePlatforms(race, dt);
    updateCollapse(race, dt);
    for (const r of race.racers) {
      if (r.seated || r.eliminated) continue;
      try {
        const wish = r.isPlayer && !r.useAI ? (input || { x: 0, z: 0, jump: false, dive: false }) : botWish(race, r, dt);
        integrate(race, r, wish, dt);
        noteProgress(race, r, dt);
      } catch (err) {
        r.controlLock = 0;
        r.flail = 0;
        r.grabT = 0;
        if (!race.fault) {
          race.fault = (err && err.message) || String(err);
          race.events.push({ t: "error", message: race.fault });
        }
      }
    }
    separate(race);
    const coins = race.course.coins;
    if (coins) {
      const player = race.player;
      for (let i = 0; i < coins.length; i++) {
        const c = coins[i];
        if (c.got || player.seated) continue;
        const dx = player.pos.x - c.x;
        const dz = player.pos.z - c.z;
        if (dx * dx + dz * dz > 1.6) continue;
        if (Math.abs(player.pos.y + 0.8 - c.y) > 1.5) continue;
        c.got = true;
        race.coins++;
        race.events.push({ t: "coin", n: race.coins });
      }
    }
    hazards(race, dt);
    enemies(race, dt);
    board(race);
    shoveCrates(race);
    if (race.kind === "survival" && race.phase === "race" && race.survival && race.time >= (race.survival.grace == null ? 8 : race.survival.grace)) {
      const gust = Math.sin(race.time * 0.7) * 2.2;
      for (const r of race.racers) {
        if (!r.eliminated && !r.seated && r.hitCause) r.vel.x += gust * dt;
      }
    }
    updateSurvival(race, dt);
    keepSurvivalBots(race);
    checkQualify(race);
    checkSurvival(race);
    checkCrown(race, dt);
    notePlayerHits(race, ev0);
    const playerZone = zoneAt(race, race.player.pos.z);
    if (playerZone && playerZone !== race.zoneId) {
      race.zoneId = playerZone;
      const zone = race.course.zones.find((z) => z.id === playerZone);
      if (zone) race.events.push({ t: "zone", name: zone.name });
    }
    if (race.phase === "race" && race.shipRound && race.forceLaunch && race.player.seated) {
      beginLaunch(race);
    } else if (race.phase === "race" && race.shipRound && (race.seatsFilled >= cfg.seats || race.time >= (race.roundSeconds || cfg.raceSeconds))) {
      if (race.player.seated) beginLaunch(race);
      else eliminate(race);
    } else if (race.phase === "race" && !race.shipRound && race.time + 1e-3 >= (race.roundSeconds || cfg.raceSeconds)) {
      if (race.kind === "crown") bankFillCrown(race);
      race.phase = "results";
      race.result = race.player.qualified ? "qualified" : "out";
      if (!race.player.qualified) race.player.seated = false;
      race.events.push({ t: race.player.qualified ? "roundwin" : "eliminated" });
    }
    if (race.shake > 0) race.shake = Math.max(0, race.shake - dt * 1.5);
    return;
  }

  if (race.phase === "launch" || (race.phase === "results" && race.result === "escaped")) {
    race.launchT += dt;
    race.launchV += 4.5 * dt;
    race.launchY += race.launchV * dt;
    race.shipY = race.course.ship.y + race.launchY;
    if (race.player.emote === "wave") {
      race.player.waveT = (race.player.waveT || 0) + dt;
      if (race.player.waveT > 0.7 && race.player.waveT < 2.2) race.player.emote = "cheer";
      if (race.player.waveT >= 2.2) race.player.emote = "idle";
    }
    const launchHold = race.holdLaunch > 0 ? race.holdLaunch : 1.25;
    if (race.phase === "launch" && race.launchT > launchHold) race.phase = "results";
    if (race.shake > 0) race.shake = Math.max(0, race.shake - dt * 0.7);
  }
}

function zoneAt(race, z) {
  let id = race.course.zones[0].id;
  for (const zone of race.course.zones) {
    if (z >= zone.z0) id = zone.id;
  }
  return id;
}
