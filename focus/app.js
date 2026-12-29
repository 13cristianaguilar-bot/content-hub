const SUPABASE_URL = "https://udkbnlpnfyjuwlstfxhr.supabase.co";
const PUBLISHABLE = "sb_publishable_lwmiHRxf1Hdf2Z4b_aJkjg_ck7u1ms4";
const API = `${SUPABASE_URL}/functions/v1/focus-api`;
const KEY_STORE = "signal_focus_key";

const state = {
  key: "",
  data: null,
  screen: "today",
  sheetId: null,
};

const $ = (id) => document.getElementById(id);

function haptic(ms = 10) {
  if (navigator.vibrate) {
    try { navigator.vibrate(ms); } catch (_) {}
  }
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("on"), 1600);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isSafari() {
  const ua = navigator.userAgent;
  return isIos() || (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua));
}

function saveKey(key) {
  localStorage.setItem(KEY_STORE, key);
  const req = indexedDB.open("signal-focus", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("kv");
  req.onsuccess = () => {
    const tx = req.result.transaction("kv", "readwrite");
    tx.objectStore("kv").put(key, "access_key");
  };
}

function loadKey() {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get("k");
  if (fromUrl) {
    saveKey(fromUrl);
    params.delete("k");
    const next = `${location.pathname}${params.toString() ? `?${params}` : ""}${location.hash}`;
    history.replaceState({}, "", next);
    return fromUrl;
  }
  return localStorage.getItem(KEY_STORE) || "";
}

async function api(action, payload = {}) {
  const res = await fetch(API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-focus-key": state.key,
      apikey: PUBLISHABLE,
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function fmtTime(iso) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function statusOf(occ) {
  if (occ.checkin?.status) return occ.checkin.status;
  const start = new Date(occ.starts_at).getTime();
  const now = Date.now();
  if (now >= start && now <= start + 90 * 60 * 1000) return "live";
  if (now > start + 90 * 60 * 1000) return "none";
  return "soonish";
}

function labelFor(status) {
  return ({ yes: "Yes", soon: "Soon", skip: "Skip", none: "Open", live: "Now", soonish: "Later" })[status] || status;
}

function setRing(pct) {
  const circ = 2 * Math.PI * 52;
  $("ringFg").style.strokeDasharray = String(circ);
  $("ringFg").style.strokeDashoffset = String(circ - (circ * pct) / 100);
  $("scorePct").textContent = String(pct);
}

function renderToday() {
  const d = state.data;
  $("hello").textContent = `Hey ${d.display_name}`;
  setRing(d.score.pct);
  $("streakCount").textContent = String(d.streak);
  $("scoreLine").textContent = `${d.score.earned} of ${d.score.possible} points`;
  $("levelLine").textContent = `Level ${d.level.level}, ${d.level.title}`;
  const list = $("timeline");
  list.innerHTML = "";
  if (!d.today_occurrences.length) {
    list.innerHTML = `<div class="row"><div></div><div><h3>Nothing on the board</h3><p>Enjoy the open day, or add a commitment in Goals.</p></div></div>`;
    return;
  }
  d.today_occurrences.forEach((occ) => {
    const status = statusOf(occ);
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row";
    row.innerHTML = `
      <div class="time">${fmtTime(occ.starts_at)}</div>
      <div><h3>${escapeHtml(occ.title)}</h3><p>${occ.points} points</p></div>
      <span class="pill ${status}">${labelFor(status)}</span>`;
    row.addEventListener("click", () => openSheet(occ.id));
    list.appendChild(row);
  });
}

function renderStreaks() {
  const d = state.data;
  $("streakHero").textContent = `${d.streak} day${d.streak === 1 ? "" : "s"}`;
  $("levelHero").textContent = `Level ${d.level.level}, ${d.level.title}`;
  $("xpBar").style.width = `${d.level.into}%`;
  $("xpLine").textContent = `${d.level.into} / ${d.level.next} to next level`;
  const list = $("hitList");
  list.innerHTML = "";
  (d.insights.by_commitment || []).forEach((row) => {
    const el = document.createElement("div");
    el.className = "commit";
    el.innerHTML = `<h3>${escapeHtml(row.title)}</h3><p class="meta">${row.pct}% hit rate, ${row.yes} of ${row.total}</p>`;
    list.appendChild(el);
  });
}

function barRow(label, pct, detail) {
  return `<div class="bar"><span>${escapeHtml(label)}</span><strong>${pct}%</strong><div class="track"><div class="fill" style="width:${pct}%"></div></div><span class="muted">${escapeHtml(detail)}</span></div>`;
}

function renderInsights() {
  const d = state.data;
  $("patternList").innerHTML = (d.insights.patterns || []).map((p) => `<div class="pattern"><p>${escapeHtml(p)}</p></div>`).join("");
  $("commitChart").innerHTML = (d.insights.by_commitment || []).map((r) => barRow(r.title, r.pct, `${r.yes} of ${r.total}`)).join("") || `<p class="muted">No history yet.</p>`;
  $("weekChart").innerHTML = (d.insights.by_weekday || []).map((r) => barRow(r.label, r.pct, `${r.yes} of ${r.total}`)).join("");
}

function weekdayLabel(days) {
  const names = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
  return (days || []).map((d) => names[d]).join(" ");
}

function renderGoals() {
  const d = state.data;
  $("goalList").innerHTML = "";
  d.goals.forEach((g) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "goal";
    el.innerHTML = `<h3>${escapeHtml(g.title)}</h3><p class="meta">${escapeHtml(g.detail || "")} ${g.current_value || 0}${g.target_value != null ? ` / ${g.target_value}` : ""} ${escapeHtml(g.unit || "")}</p>`;
    el.addEventListener("click", () => editGoal(g));
    $("goalList").appendChild(el);
  });
  $("commitList").innerHTML = "";
  d.commitments.forEach((c) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "commit";
    const when = c.schedule_kind === "once"
      ? fmtTime(c.once_start)
      : `${(c.local_time || "").slice(0, 5)} · ${weekdayLabel(c.weekdays)}`;
    el.innerHTML = `<h3>${escapeHtml(c.title)}</h3><p class="meta">${escapeHtml(when)} · ${c.points} pts</p>`;
    el.addEventListener("click", () => editCommit(c));
    $("commitList").appendChild(el);
  });
}

function render() {
  if (!state.data) return;
  renderToday();
  renderStreaks();
  renderInsights();
  renderGoals();
}

function showScreen(name) {
  state.screen = name;
  ["today", "streaks", "insights", "goals"].forEach((id) => {
    $(`screen-${id}`).classList.toggle("hidden", id !== name);
  });
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("on", tab.dataset.screen === name));
  $("screenTitle").textContent = ({ today: "Today", streaks: "Streaks", insights: "Insights", goals: "Goals" })[name];
}

function openSheet(id) {
  const occ = (state.data.today_occurrences || []).find((o) => o.id === id)
    || (state.data.today_occurrences || []).find((o) => statusOf(o) === "live");
  if (!occ && id !== "test") return;
  state.sheetId = occ ? occ.id : id;
  $("sheetTitle").textContent = occ ? `${occ.title}. You on it?` : "You on it?";
  $("sheetBody").textContent = occ ? `${fmtTime(occ.starts_at)} in Austin time.` : "One tap logs it.";
  $("sheet").classList.remove("hidden");
  haptic(12);
}

function closeSheet() {
  $("sheet").classList.add("hidden");
  state.sheetId = null;
}

async function submitCheckin(status) {
  if (!state.sheetId || state.sheetId === "test") {
    closeSheet();
    toast("Test check-in stays local.");
    return;
  }
  haptic(16);
  const result = await api("checkin", { occurrence_id: state.sheetId, status, source: "app" });
  state.data = result.state;
  closeSheet();
  render();
  toast(status === "yes" ? "Logged. Points added." : "Logged.");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function openEditor(title, fieldsHtml, onSave) {
  $("editorTitle").textContent = title;
  $("editorFields").innerHTML = fieldsHtml;
  $("editor").classList.remove("hidden");
  $("editorForm").onsubmit = async (e) => {
    e.preventDefault();
    await onSave(new FormData($("editorForm")));
    $("editor").classList.add("hidden");
  };
}

function editGoal(goal = {}) {
  openEditor(goal.id ? "Edit goal" : "New goal", `
    <div class="field"><label>Title</label><input name="title" value="${escapeHtml(goal.title || "")}" required /></div>
    <div class="field"><label>Detail</label><input name="detail" value="${escapeHtml(goal.detail || "")}" /></div>
    <div class="field"><label>Current</label><input name="current_value" type="number" value="${goal.current_value ?? 0}" /></div>
    <div class="field"><label>Target</label><input name="target_value" type="number" value="${goal.target_value ?? ""}" /></div>
    <div class="field"><label>Unit</label><input name="unit" value="${escapeHtml(goal.unit || "")}" /></div>
    ${goal.id ? `<button type="button" class="btn ghost" id="deleteGoal">Remove goal</button>` : ""}
  `, async (form) => {
    const result = await api("save_goal", {
      goal: {
        id: goal.id,
        title: form.get("title"),
        detail: form.get("detail"),
        current_value: form.get("current_value"),
        target_value: form.get("target_value"),
        unit: form.get("unit"),
      },
    });
    state.data = result.state;
    render();
    toast("Goal saved.");
  });
  const del = $("deleteGoal");
  if (del) {
    del.onclick = async () => {
      const result = await api("delete_goal", { id: goal.id });
      state.data = result.state;
      $("editor").classList.add("hidden");
      render();
    };
  }
}

function editCommit(commit = {}) {
  const days = commit.weekdays || [1, 2, 3, 4, 5];
  openEditor(commit.id ? "Edit commitment" : "New commitment", `
    <div class="field"><label>Title</label><input name="title" value="${escapeHtml(commit.title || "")}" required /></div>
    <div class="field"><label>Time</label><input name="local_time" type="time" value="${(commit.local_time || "09:00").slice(0, 5)}" /></div>
    <div class="field"><label>End</label><input name="end_time" type="time" value="${(commit.end_time || "").slice(0, 5)}" /></div>
    <div class="field"><label>Points</label><input name="points" type="number" value="${commit.points ?? 10}" /></div>
    <div class="field"><label>Days</label><div class="days" id="dayPick">${[1,2,3,4,5,6,7].map((d) => `<button type="button" data-day="${d}" class="${days.includes(d) ? "on" : ""}">${["","M","T","W","T","F","S","S"][d]}</button>`).join("")}</div></div>
    ${commit.id ? `<button type="button" class="btn ghost" id="deleteCommit">Remove commitment</button>` : ""}
  `, async (form) => {
    const weekdays = [...document.querySelectorAll("#dayPick button.on")].map((b) => Number(b.dataset.day));
    const result = await api("save_commitment", {
      commitment: {
        id: commit.id,
        title: form.get("title"),
        schedule_kind: "weekly",
        local_time: form.get("local_time"),
        end_time: form.get("end_time") || null,
        points: form.get("points"),
        weekdays,
        source: commit.source || "manual",
      },
    });
    state.data = result.state;
    render();
    toast("Commitment saved.");
  });
  $("dayPick").onclick = (e) => {
    const btn = e.target.closest("button[data-day]");
    if (btn) btn.classList.toggle("on");
  };
  const del = $("deleteCommit");
  if (del) {
    del.onclick = async () => {
      const result = await api("delete_commitment", { id: commit.id });
      state.data = result.state;
      $("editor").classList.add("hidden");
      render();
    };
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function enableNotifications() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    toast("This browser cannot take push.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    toast("Notifications stay off until you allow them.");
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const vapid = state.data?.vapid_public_key;
  if (!vapid) throw new Error("Missing VAPID key");
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapid),
  });
  await api("subscribe", { subscription: sub.toJSON() });
  toast("Notifications on.");
  haptic(18);
}

async function boot() {
  state.key = loadKey();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type === "open-checkin" && event.data.occurrence_id) openSheet(event.data.occurrence_id);
    });
  }

  setTimeout(() => $("splash").classList.add("out"), 700);

  if (!state.key) {
    $("lock").classList.remove("hidden");
    return;
  }

  const forceOnboard = new URLSearchParams(location.search).get("onboard") === "1";
  const needsInstall = forceOnboard || (isIos() && isSafari() && !isStandalone() && !localStorage.getItem("signal_focus_onboarded"));
  if (needsInstall) $("onboard").classList.remove("hidden");

  try {
    state.data = await api("bootstrap");
  } catch (err) {
    $("lock").classList.remove("hidden");
    $("lock").querySelector("p").textContent = "This install link is missing or expired. Open the private Signal link again.";
    return;
  }

  $("app").classList.remove("hidden");
  render();

  const params = new URLSearchParams(location.search);
  const checkin = params.get("checkin");
  if (checkin) openSheet(checkin);

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      haptic(8);
      showScreen(tab.dataset.screen);
    });
  });
  $("notifyBtn").addEventListener("click", () => enableNotifications().catch((err) => toast(err.message)));
  $("sheet").addEventListener("click", (e) => {
    if (e.target.id === "sheet") closeSheet();
    const btn = e.target.closest("[data-status]");
    if (btn) submitCheckin(btn.dataset.status).catch((err) => toast(err.message));
  });
  $("onboardDone").addEventListener("click", () => {
    localStorage.setItem("signal_focus_onboarded", "1");
    $("onboard").classList.add("hidden");
    document.querySelector(".tabs")?.classList.remove("hidden");
  });
  if (!$("onboard").classList.contains("hidden")) {
    document.querySelector(".tabs")?.classList.add("hidden");
  }
  $("addGoal").addEventListener("click", () => editGoal());
  $("addCommit").addEventListener("click", () => editCommit());
  $("editorCancel").addEventListener("click", () => $("editor").classList.add("hidden"));
}

boot();
