# Signal Focus

Personal accountability PWA for Cristian Aguilar. Install it on the iPhone Home Screen. When a commitment starts, Signal asks: you on it?

Live URL: https://13cristianaguilar-bot.github.io/content-hub/focus/

## Install on iPhone

1. Open the private install link in Safari. The link includes the access key as `?k=...`. The key is stored in this Supabase project under Vault secret `FOCUS_ACCESS_KEY`. It is not committed to this repo.
2. Tap Share, then Add to Home Screen, then Add.
3. Open Signal from the Home Screen icon, not from Safari.
4. Tap Notify, then allow notifications.

iOS 16.4 or later is required for web push. iOS does not support notification action buttons for web push. Tapping the notification opens a Yes / Soon / Skip sheet. Android and desktop Chrome show Yes / Soon / Skip on the notification itself.

## Access key

Writes go through Edge Functions. The browser sends:

```
x-focus-key: <FOCUS_ACCESS_KEY>
apikey: <Supabase publishable key>
```

There is no login screen. The first open of the install link stores the key on the phone.

Supabase project ref: `udkbnlpnfyjuwlstfxhr`

## Calendar sync

His assistant can push Google Calendar events in as one-off commitments.

**Endpoint**

```
POST https://udkbnlpnfyjuwlstfxhr.supabase.co/functions/v1/sync-calendar
```

**Auth header** (either one works)

```
Authorization: Bearer <FOCUS_ACCESS_KEY>
```

or

```
x-focus-key: <FOCUS_ACCESS_KEY>
```

Also send the Supabase publishable key if the gateway asks for it:

```
apikey: <Supabase publishable key>
```

The access key lives in Vault as `FOCUS_ACCESS_KEY`. Do not put it in client-side calendar tools that get committed to git.

**Body**

A JSON list:

```json
[
  {
    "title": "Call with Alex",
    "start": "2026-12-29T15:00:00-06:00",
    "end": "2026-12-29T15:30:00-06:00"
  }
]
```

Or an object with an `events` array of the same items.

`start` and `end` must be ISO 8601 datetimes. Times are stored as given and shown in America/Chicago.

The function upserts those events as one-off commitments for the dates in the payload. Calendar items on those dates that are missing from the new list are marked inactive.

**Example**

```bash
curl -X POST "https://udkbnlpnfyjuwlstfxhr.supabase.co/functions/v1/sync-calendar" \
  -H "Authorization: Bearer $FOCUS_ACCESS_KEY" \
  -H "Content-Type: application/json" \
  -d '[{"title":"Call with Alex","start":"2026-12-29T15:00:00-06:00","end":"2026-12-29T15:30:00-06:00"}]'
```

**Success**

```json
{ "ok": true, "imported": 1, "dates": ["2026-12-29"] }
```

## Push dispatch

`pg_cron` job `signal-focus-dispatch` calls `focus-dispatch` every minute. The cron secret is Vault `FOCUS_CRON_SECRET`. The VAPID private key is Vault `FOCUS_VAPID_PRIVATE_KEY`. The public key is Vault `FOCUS_VAPID_PUBLIC_KEY`.

## Seed schedule

America/Chicago, weekdays unless noted:

- 7:00 AM Prayer and planning
- 7:30 AM Gym
- 9:00 AM Outreach and follow-ups
- 12:30 PM Walk after lunch
- 1:00 to 5:00 PM Sales block: call active deals
- 6:30 PM Gym
- 8:00 PM Client work
- Monday 5:00 PM Mentoring Chico

Commitments and goals are editable on the Goals screen.
