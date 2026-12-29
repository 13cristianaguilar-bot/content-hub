import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const TZ = "America/Chicago";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-focus-key",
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

function chicagoDate(iso: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date(iso));
}

function readKey(req: Request) {
  const header = req.headers.get("x-focus-key");
  if (header) return header;
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const sb = admin();
  const key = readKey(req);
  const { data: settings } = await sb.from("focus_settings").select("access_key_hash").eq("id", 1).maybeSingle();
  if (!key || !settings || (await sha256(key)) !== settings.access_key_hash) {
    return json({ error: "Unauthorized" }, 401);
  }

  const raw = await req.json().catch(() => null);
  const events = Array.isArray(raw) ? raw : Array.isArray(raw?.events) ? raw.events : null;
  if (!events) return json({ error: "Send a JSON list of {title, start, end}" }, 400);

  const upserts = [];
  const dates = new Set<string>();
  for (const event of events) {
    const title = String(event?.title || "").trim();
    const start = event?.start;
    const end = event?.end || null;
    if (!title || !start) continue;
    const startDate = new Date(start);
    if (Number.isNaN(startDate.getTime())) continue;
    const localDate = chicagoDate(startDate.toISOString());
    dates.add(localDate);
    const calendarKey = `${localDate}|${startDate.toISOString()}|${title}`;
    upserts.push({
      title,
      notes: "Synced from calendar",
      schedule_kind: "once",
      weekdays: [],
      once_start: startDate.toISOString(),
      once_end: end ? new Date(end).toISOString() : null,
      points: 10,
      active: true,
      source: "calendar",
      calendar_key: calendarKey,
      sort_order: 200,
      updated_at: new Date().toISOString(),
    });
  }

  if (upserts.length) {
    const { error } = await sb.from("commitments").upsert(upserts, { onConflict: "calendar_key" });
    if (error) return json({ error: error.message }, 500);
  }

  // Drop calendar one-offs for those dates that were not in this payload.
  if (dates.size) {
    const { data: existing } = await sb.from("commitments").select("id, calendar_key, once_start").eq("source", "calendar").eq("active", true);
    const keep = new Set(upserts.map((u) => u.calendar_key));
    for (const row of existing || []) {
      if (!row.once_start) continue;
      const localDate = chicagoDate(row.once_start);
      if (dates.has(localDate) && row.calendar_key && !keep.has(row.calendar_key)) {
        await sb.from("commitments").update({ active: false, updated_at: new Date().toISOString() }).eq("id", row.id);
      }
    }
  }

  return json({ ok: true, imported: upserts.length, dates: [...dates] });
});
