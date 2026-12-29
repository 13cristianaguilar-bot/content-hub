import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const TZ = "America/Chicago";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-focus-key, x-cron-secret",
};

type Commitment = {
  id: string;
  title: string;
  notes: string | null;
  schedule_kind: "weekly" | "once";
  weekdays: number[];
  local_time: string | null;
  end_time: string | null;
  once_start: string | null;
  once_end: string | null;
  timezone: string;
  points: number;
  active: boolean;
  source: string;
  calendar_key: string | null;
  sort_order: number;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function admin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function sha256(value: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function chicagoParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: weekdayMap[parts.weekday] ?? 1,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function zonedLocalToUtc(dateStr: string, timeStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const parts = chicagoParts(guess);
  const asIf = Date.UTC(
    Number(parts.date.slice(0, 4)),
    Number(parts.date.slice(5, 7)) - 1,
    Number(parts.date.slice(8, 10)),
    parts.hour,
    parts.minute,
    0,
  );
  const wanted = Date.UTC(y, m - 1, d, hh, mm, 0);
  return new Date(guess.getTime() + (wanted - asIf));
}

function addDays(dateStr: string, days: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function weekdayOf(dateStr: string) {
  const noon = zonedLocalToUtc(dateStr, "12:00");
  return chicagoParts(noon).weekday;
}

async function requireKey(req: Request, sb: ReturnType<typeof admin>) {
  const key = req.headers.get("x-focus-key") || "";
  if (!key) return false;
  const { data } = await sb.from("focus_settings").select("access_key_hash").eq("id", 1).maybeSingle();
  if (!data?.access_key_hash) return false;
  return (await sha256(key)) === data.access_key_hash;
}

async function ensureOccurrences(sb: ReturnType<typeof admin>, fromDate: string, days: number) {
  const { data: commitments, error } = await sb.from("commitments").select("*").eq("active", true);
  if (error) throw error;
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < days; i++) {
    const dateStr = addDays(fromDate, i);
    const weekday = weekdayOf(dateStr);
    for (const c of (commitments || []) as Commitment[]) {
      if (c.schedule_kind === "weekly") {
        if (!c.local_time || !(c.weekdays || []).includes(weekday)) continue;
        const start = zonedLocalToUtc(dateStr, c.local_time.slice(0, 5));
        const end = c.end_time ? zonedLocalToUtc(dateStr, c.end_time.slice(0, 5)) : null;
        rows.push({
          commitment_id: c.id,
          title: c.title,
          starts_at: start.toISOString(),
          ends_at: end ? end.toISOString() : null,
          local_date: dateStr,
          points: c.points,
        });
      } else if (c.once_start) {
        const start = new Date(c.once_start);
        const local = chicagoParts(start);
        if (local.date !== dateStr) continue;
        rows.push({
          commitment_id: c.id,
          title: c.title,
          starts_at: start.toISOString(),
          ends_at: c.once_end,
          local_date: dateStr,
          points: c.points,
        });
      }
    }
  }
  if (!rows.length) return;
  const { error: upErr } = await sb.from("occurrences").upsert(rows, {
    onConflict: "commitment_id,starts_at",
    ignoreDuplicates: true,
  });
  if (upErr) throw upErr;
}

function levelFromPoints(points: number) {
  const level = Math.floor(points / 100) + 1;
  const into = points % 100;
  const titles = ["Spark", "Steady", "Locked in", "Relentless", "Signal", "Closer", "Standard"];
  return {
    level,
    title: titles[Math.min(level - 1, titles.length - 1)],
    points,
    into,
    next: 100,
  };
}

async function buildState(sb: ReturnType<typeof admin>) {
  const today = chicagoParts().date;
  await ensureOccurrences(sb, addDays(today, -21), 28);

  const [{ data: settings }, { data: occ }, { data: goals }, { data: commitments }] = await Promise.all([
    sb.from("focus_settings").select("vapid_public_key, timezone, display_name").eq("id", 1).maybeSingle(),
    sb.from("occurrences").select("*, checkins(*)").gte("local_date", addDays(today, -21)).lte("local_date", today).order("starts_at"),
    sb.from("goals").select("*").order("sort_order"),
    sb.from("commitments").select("*").eq("active", true).order("sort_order"),
  ]);

  const occurrences = (occ || []).map((row: Record<string, unknown>) => {
    const check = Array.isArray(row.checkins) ? row.checkins[0] : row.checkins;
    return { ...row, checkin: check || null, checkins: undefined };
  });

  const todayRows = occurrences.filter((o: { local_date: string }) => o.local_date === today);
  const possible = todayRows.reduce((s: number, o: { points: number }) => s + (o.points || 0), 0);
  const earned = todayRows.reduce((s: number, o: { checkin?: { points_awarded?: number } | null }) => s + (o.checkin?.points_awarded || 0), 0);

  const yesDates = new Set(
    occurrences
      .filter((o: { checkin?: { status?: string } | null }) => o.checkin?.status === "yes")
      .map((o: { local_date: string }) => o.local_date),
  );
  let streak = 0;
  let cursor = today;
  if (!yesDates.has(today)) cursor = addDays(today, -1);
  while (yesDates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  const totalPoints = occurrences.reduce(
    (s: number, o: { checkin?: { points_awarded?: number } | null }) => s + (o.checkin?.points_awarded || 0),
    0,
  );

  const byCommitment: Record<string, { title: string; yes: number; total: number }> = {};
  const byWeekday = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ weekday: d, yes: 0, total: 0 }));
  for (const o of occurrences as Array<{ title: string; local_date: string; starts_at: string; checkin?: { status?: string; source?: string } | null }>) {
    if (o.local_date > today) continue;
    if (!o.checkin || o.checkin.source === "system") continue;
    const hit = o.checkin?.status === "yes" ? 1 : 0;
    if (!byCommitment[o.title]) byCommitment[o.title] = { title: o.title, yes: 0, total: 0 };
    byCommitment[o.title].yes += hit;
    byCommitment[o.title].total += 1;
    const wd = weekdayOf(o.local_date);
    byWeekday[wd - 1].yes += hit;
    byWeekday[wd - 1].total += 1;
  }

  const patterns: string[] = [];
  for (const row of Object.values(byCommitment)) {
    if (row.total < 3) continue;
    const pct = Math.round((row.yes / row.total) * 100);
    patterns.push(`You hit ${row.title} ${pct}% of the time.`);
  }
  const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const sales = (occurrences as Array<{ title: string; local_date: string; checkin?: { status?: string; source?: string } | null }>).filter((o) =>
    o.title.toLowerCase().includes("sales") && o.checkin && o.checkin.source !== "system"
  );
  if (sales.length >= 3) {
    const friday = sales.filter((o) => weekdayOf(o.local_date) === 5);
    if (friday.length) {
      const pct = Math.round((friday.filter((o) => o.checkin?.status === "yes").length / friday.length) * 100);
      patterns.push(`Sales blocks land ${pct}% of the time on Fridays.`);
    }
  }
  const gymMorning = (occurrences as Array<{ title: string; starts_at: string; checkin?: { status?: string; source?: string } | null }>).filter((o) => {
    if (o.title !== "Gym" || !o.checkin || o.checkin.source === "system") return false;
    return chicagoParts(new Date(o.starts_at)).hour < 12;
  });
  if (gymMorning.length >= 3) {
    const pct = Math.round((gymMorning.filter((o) => o.checkin?.status === "yes").length / gymMorning.length) * 100);
    patterns.push(`You hit Gym ${pct}% of mornings.`);
  }
  if (!patterns.length) {
    patterns.push("Check in for a few days and your patterns will show up here.");
  }

  return {
    now: new Date().toISOString(),
    today,
    timezone: settings?.timezone || TZ,
    display_name: settings?.display_name || "Cristian",
    vapid_public_key: settings?.vapid_public_key || null,
    today_occurrences: todayRows,
    commitments: commitments || [],
    goals: goals || [],
    score: { earned, possible, pct: possible ? Math.round((earned / possible) * 100) : 0 },
    streak,
    level: levelFromPoints(totalPoints),
    insights: {
      by_commitment: Object.values(byCommitment).map((r) => ({
        ...r,
        pct: r.total ? Math.round((r.yes / r.total) * 100) : 0,
      })),
      by_weekday: byWeekday.map((r) => ({
        ...r,
        label: weekdayNames[r.weekday - 1],
        pct: r.total ? Math.round((r.yes / r.total) * 100) : 0,
      })),
      patterns,
    },
  };
}

async function recordCheckin(
  sb: ReturnType<typeof admin>,
  occurrenceId: string,
  status: string,
  source: string,
) {
  if (!["yes", "soon", "skip", "none"].includes(status)) throw new Error("Bad status");
  const { data: occ, error } = await sb.from("occurrences").select("*").eq("id", occurrenceId).maybeSingle();
  if (error) throw error;
  if (!occ) throw new Error("Occurrence not found");
  const points = status === "yes" ? occ.points : 0;
  const { data, error: upErr } = await sb.from("checkins").upsert({
    occurrence_id: occurrenceId,
    status,
    checked_at: new Date().toISOString(),
    source,
    points_awarded: points,
  }, { onConflict: "occurrence_id" }).select("*").maybeSingle();
  if (upErr) throw upErr;
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const sb = admin();
  const url = new URL(req.url);

  if (req.method === "GET" && url.pathname.endsWith("/health")) {
    return json({ ok: true, app: "signal-focus" });
  }

  if (!(await requireKey(req, sb))) return json({ error: "Unauthorized" }, 401);

  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const action = body.action || url.searchParams.get("action") || "bootstrap";

    if (action === "bootstrap" || action === "state") {
      return json(await buildState(sb));
    }

    if (action === "checkin") {
      const saved = await recordCheckin(sb, body.occurrence_id, body.status, body.source || "app");
      return json({ ok: true, checkin: saved, state: await buildState(sb) });
    }

    if (action === "subscribe") {
      const sub = body.subscription || {};
      const endpoint = sub.endpoint;
      const p256dh = sub.keys?.p256dh;
      const auth = sub.keys?.auth;
      if (!endpoint || !p256dh || !auth) return json({ error: "Bad subscription" }, 400);
      const { error } = await sb.from("push_subscriptions").upsert({
        endpoint,
        p256dh,
        auth,
        user_agent: req.headers.get("user-agent"),
        last_seen_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "save_commitment") {
      const c = body.commitment || {};
      const row = {
        title: String(c.title || "").trim(),
        notes: c.notes || null,
        schedule_kind: c.schedule_kind === "once" ? "once" : "weekly",
        weekdays: Array.isArray(c.weekdays) ? c.weekdays : [1, 2, 3, 4, 5],
        local_time: c.local_time || null,
        end_time: c.end_time || null,
        once_start: c.once_start || null,
        once_end: c.once_end || null,
        points: Number(c.points || 10),
        active: c.active !== false,
        source: c.source || "manual",
        sort_order: Number(c.sort_order || 100),
        updated_at: new Date().toISOString(),
      };
      if (!row.title) return json({ error: "Title required" }, 400);
      if (c.id) {
        const { error } = await sb.from("commitments").update(row).eq("id", c.id);
        if (error) throw error;
      } else {
        const { error } = await sb.from("commitments").insert(row);
        if (error) throw error;
      }
      return json({ ok: true, state: await buildState(sb) });
    }

    if (action === "delete_commitment") {
      const { error } = await sb.from("commitments").update({ active: false, updated_at: new Date().toISOString() }).eq("id", body.id);
      if (error) throw error;
      return json({ ok: true, state: await buildState(sb) });
    }

    if (action === "save_goal") {
      const g = body.goal || {};
      const row = {
        title: String(g.title || "").trim(),
        detail: g.detail || null,
        target_value: g.target_value === "" || g.target_value == null ? null : Number(g.target_value),
        current_value: Number(g.current_value || 0),
        unit: g.unit || null,
        sort_order: Number(g.sort_order || 100),
        updated_at: new Date().toISOString(),
      };
      if (!row.title) return json({ error: "Title required" }, 400);
      if (g.id) {
        const { error } = await sb.from("goals").update(row).eq("id", g.id);
        if (error) throw error;
      } else {
        const { error } = await sb.from("goals").insert(row);
        if (error) throw error;
      }
      return json({ ok: true, state: await buildState(sb) });
    }

    if (action === "delete_goal") {
      const { error } = await sb.from("goals").delete().eq("id", body.id);
      if (error) throw error;
      return json({ ok: true, state: await buildState(sb) });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Server error" }, 500);
  }
});
