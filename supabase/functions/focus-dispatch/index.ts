import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const TZ = "America/Chicago";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret, x-focus-key",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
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
  return chicagoParts(zonedLocalToUtc(dateStr, "12:00")).weekday;
}

async function ensureToday(sb: ReturnType<typeof admin>) {
  const today = chicagoParts().date;
  const weekday = weekdayOf(today);
  const { data: commitments } = await sb.from("commitments").select("*").eq("active", true);
  const rows: Record<string, unknown>[] = [];
  for (const c of commitments || []) {
    if (c.schedule_kind === "weekly") {
      if (!c.local_time || !(c.weekdays || []).includes(weekday)) continue;
      const start = zonedLocalToUtc(today, String(c.local_time).slice(0, 5));
      const end = c.end_time ? zonedLocalToUtc(today, String(c.end_time).slice(0, 5)) : null;
      rows.push({
        commitment_id: c.id,
        title: c.title,
        starts_at: start.toISOString(),
        ends_at: end ? end.toISOString() : null,
        local_date: today,
        points: c.points,
      });
    } else if (c.once_start) {
      const start = new Date(c.once_start);
      if (chicagoParts(start).date !== today) continue;
      rows.push({
        commitment_id: c.id,
        title: c.title,
        starts_at: start.toISOString(),
        ends_at: c.once_end,
        local_date: today,
        points: c.points,
      });
    }
  }
  if (rows.length) {
    await sb.from("occurrences").upsert(rows, { onConflict: "commitment_id,starts_at", ignoreDuplicates: true });
  }
}

function promptFor(title: string) {
  const short = title.replace(/:.*$/, "").trim();
  return `${short} time. You on it?`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const sb = admin();
  const { data: settings } = await sb.from("focus_settings").select("*").eq("id", 1).maybeSingle();
  if (!settings) return json({ error: "Not configured" }, 500);

  const cron = req.headers.get("x-cron-secret") || "";
  const focus = req.headers.get("x-focus-key") || "";
  const cronOk = cron && (await sha256(cron)) === settings.cron_secret_hash;
  const keyOk = focus && (await sha256(focus)) === settings.access_key_hash;
  if (!cronOk && !keyOk) return json({ error: "Unauthorized" }, 401);

  const url = new URL(req.url);
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const test = Boolean(body.test || url.searchParams.get("test"));

  webpush.setVapidDetails(
    "mailto:focus@signals.marketing",
    settings.vapid_public_key,
    settings.vapid_private_key,
  );

  await ensureToday(sb);
  const now = Date.now();
  const windowStart = new Date(now - 2 * 60 * 1000).toISOString();
  const windowEnd = new Date(now + 30 * 1000).toISOString();

  const { data: due } = await sb
    .from("occurrences")
    .select("*, checkins(status)")
    .gte("starts_at", windowStart)
    .lte("starts_at", windowEnd)
    .is("notified_at", null);

  const { data: nudgeDue } = await sb
    .from("occurrences")
    .select("*, checkins(status)")
    .lte("starts_at", new Date(now - 25 * 60 * 1000).toISOString())
    .gte("starts_at", new Date(now - 40 * 60 * 1000).toISOString())
    .is("nudge_sent_at", null)
    .not("notified_at", "is", null);

  const { data: subs } = await sb.from("push_subscriptions").select("*");
  const subscriptions = subs || [];

  async function sendAll(payload: Record<string, unknown>) {
    const results = [];
    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(payload),
        );
        results.push({ endpoint: sub.endpoint.slice(0, 48), ok: true });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await sb.from("push_subscriptions").delete().eq("id", sub.id);
        }
        results.push({
          endpoint: sub.endpoint.slice(0, 48),
          ok: false,
          status: status || 0,
          error: err instanceof Error ? err.message : "send failed",
        });
      }
    }
    return results;
  }

  const sent = [];
  if (test) {
    const payload = {
      title: "Gym time. You on it?",
      body: "One tap logs it. Yes, Soon, or Skip.",
      occurrence_id: body.occurrence_id || null,
      url: "./?checkin=test",
      tag: "focus-test",
    };
    const results = await sendAll(payload);
    return json({ ok: true, test: true, subscribers: subscriptions.length, results });
  }

  for (const occ of due || []) {
    const already = Array.isArray(occ.checkins) ? occ.checkins[0] : occ.checkins;
    if (already?.status) {
      await sb.from("occurrences").update({ notified_at: new Date().toISOString() }).eq("id", occ.id);
      continue;
    }
    const payload = {
      title: promptFor(occ.title),
      body: "One tap logs it. Yes, Soon, or Skip.",
      occurrence_id: occ.id,
      url: `./?checkin=${occ.id}`,
      tag: `focus-${occ.id}`,
      actions: [
        { action: "yes", title: "Yes" },
        { action: "soon", title: "Soon" },
        { action: "skip", title: "Skip" },
      ],
    };
    const results = await sendAll(payload);
    await sb.from("occurrences").update({ notified_at: new Date().toISOString() }).eq("id", occ.id);
    sent.push({ id: occ.id, title: occ.title, kind: "start", results });
  }

  for (const occ of nudgeDue || []) {
    const already = Array.isArray(occ.checkins) ? occ.checkins[0] : occ.checkins;
    if (already?.status) {
      await sb.from("occurrences").update({ nudge_sent_at: new Date().toISOString() }).eq("id", occ.id);
      continue;
    }
    const payload = {
      title: `${occ.title} is still open.`,
      body: "No rush. Tap when you are on it.",
      occurrence_id: occ.id,
      url: `./?checkin=${occ.id}`,
      tag: `focus-nudge-${occ.id}`,
    };
    const results = await sendAll(payload);
    await sb.from("occurrences").update({ nudge_sent_at: new Date().toISOString() }).eq("id", occ.id);
    sent.push({ id: occ.id, title: occ.title, kind: "nudge", results });
  }

  // Mark long-unanswered occurrences as none, without extra notifications.
  const staleBefore = new Date(now - 90 * 60 * 1000).toISOString();
  const { data: stale } = await sb
    .from("occurrences")
    .select("id, checkins(status)")
    .lt("starts_at", staleBefore)
    .gte("starts_at", new Date(now - 36 * 60 * 60 * 1000).toISOString());
  for (const occ of stale || []) {
    const already = Array.isArray(occ.checkins) ? occ.checkins[0] : occ.checkins;
    if (already?.status) continue;
    await sb.from("checkins").upsert({
      occurrence_id: occ.id,
      status: "none",
      source: "system",
      points_awarded: 0,
    }, { onConflict: "occurrence_id" });
  }

  return json({
    ok: true,
    subscribers: subscriptions.length,
    due: (due || []).length,
    sent,
  });
});
