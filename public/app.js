import { read, valid, latest, drop, period } from "./chain.js";
const $ = (id) => document.getElementById(id);
const paths = {
  star: "M12 2l3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1z",
  pulse: "M2 12h5l3-9 4 18 3-9h5",
  link: "M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
  layout: "M3 4h7v16H3zM14 4h7v6h-7zM14 14h7v6h-7z",
  external: "M6 18 18 6M6 6h12v12",
  close: "M6 6l12 12M18 6 6 18",
  current_hold: "M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5",
  next_reward: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
  available:
    "M21 9V6H5a2 2 0 0 1 0-4h13v4M3 4v14q0 2 2 2h16v-4M21 10h-5a3 3 0 0 0 0 6h5z",
  claimed: "M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9M8 12l3 3 5-6",
};
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}"/></svg>`;
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));
const titles = {
  current_hold: "Current hold",
  next_reward: "Next reward",
  available: "Available",
  claimed: "Total claimed",
};
const get = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
function save(k, v) {
  try {
    localStorage.setItem(k, v);
    return true;
  } catch {
    toast("Storage unavailable");
  }
}
function list(k) {
  try {
    const data = JSON.parse(get(k));
    if (Array.isArray(data)) return data;
  } catch {}
  return [];
}
const watchKey = "watchlist_soul_ids",
  orderKey = "tile_order";
function savedSouls() {
  const ids = list(watchKey)
    .map((value) => String(value).trim().replace(/^#?0*/, ""))
    .filter(valid);
  return [...new Set(ids)];
}
let watch = savedSouls();
const shortcuts = document.createElement("nav");
shortcuts.id = "saved-souls";
shortcuts.setAttribute("aria-label", "Watchlist");
$("notice").before(shortcuts);
shortcuts.onclick = (e) => {
  const value = e.target.closest("button")?.dataset.soul;
  if (value && value !== id) load(value);
};
window.addEventListener("storage", (e) => {
  if (e.key !== watchKey && e.key !== null) return;
  watch = savedSouls();
  star();
  if (modal.open && $("title").textContent === "Watchlist") manage(false);
});

let order = [
  ...new Set([
    ...list(orderKey).filter((k) => Object.hasOwn(titles, k)),
    ...Object.keys(titles),
  ]),
];
let id,
  data,
  price,
  request = 0,
  months = 12,
  timeout;
const fmt = (n, d = 2) =>
  n == null
    ? "—"
    : n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: d,
      });
function toast(message) {
  $("toast").textContent = message;
  clearTimeout(timeout);
  timeout = setTimeout(() => ($("toast").textContent = ""), 2300);
}
function countdown() {
  const el = $("timer");
  if (!el || !data?.end) return;
  const seconds = Math.max(
    0,
    data.end -
      data.now -
      Math.floor((performance.now() - data.loadedAt) / 1000),
  );
  el.textContent =
    Math.floor(seconds / 86400) +
    "d " +
    [3600, 60, 1]
      .map((n, i) =>
        String(Math.floor(seconds / n) % (i ? 60 : 24)).padStart(2, "0"),
      )
      .join(":");
  $("progress").value = Math.max(0, period - seconds);
  if (
    !seconds &&
    data.now < data.end &&
    !document.hidden &&
    !$("refresh").disabled
  ) {
    load(id);
  }
}
setInterval(countdown, 1000);
function calendar() {
  if (!data?.end) return "No scheduled reward";
  const date = (s) =>
    new Date(s * 1000).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const time = new Date(data.end * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `<a title="Add to Google Calendar" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/render?action=TEMPLATE&text=Next+Soul+Reward&details=${data.next_reward}+WBT&dates=${date(data.end)}/${date(data.end + 300)}">${time} ↗</a>`;
}
let claimed, checkingTotal;
function render() {
  $("price").textContent = fmt(price, 4);
  const notes = {
    current_hold: data
      ? `<span class="badge">Level ${data.level}</span><span>${fmt(data.rate, 5)}% per 30 days</span>`
      : "",
    next_reward: data ? `<span id="timer"></span>${calendar()}` : "",
    available:
      data?.available > 0
        ? `<a href="${$("claim").href}" target="_blank" rel="noopener">Claim rewards ↗</a>`
        : data
          ? "Nothing to claim"
          : "",
    claimed:
      claimed != null
        ? "All-time rewards"
        : checkingTotal
          ? "Checking explorer…"
          : `<a href="${$("explorer").href}" target="_blank" rel="noopener">See explorer ↗</a>`,
  };
  $("metrics").innerHTML = order
    .map((k) => {
      const value = k === "claimed" ? claimed : data?.[k];
      return `<article class="${k}"><div class="label row">${icon(k)}${titles[k]}</div>
 <div class="amount" title="${value ?? "—"} WBT">${fmt(value, value > 0 && value < 1 ? 6 : 2)} <em>WBT</em></div>
 <div class="usd">${value != null && price ? "≈ " + fmt(value * price) + " USDT" : "— USDT"}</div>
 <div class="note row">${data || k === "claimed" ? notes[k] : ""}</div>
 ${k === "next_reward" && data?.end ? `<progress id="progress" max="${period}"></progress>` : ""}</article>`;
    })
    .join("");
  countdown();
  chart();
}
function chart() {
  for (const b of $("range").children)
    b.setAttribute("aria-pressed", parseInt(b.textContent) === months);
  $("bars").classList.toggle("empty", !data?.next_reward);
  if (!data?.next_reward) {
    $("bars").textContent = data
      ? "No rewards projected at this hold level and rate."
      : "—";
    return;
  }
  $("bars").innerHTML = Array.from({ length: months }, (_, i) => {
    const n = data?.forecast[i],
      height = n ? (100 * n) / data.forecast[months - 1] : 0;
    return `<div><b>${fmt(n)}</b><i style="height:${height}%"></i><small>M${i + 1}</small></div>`;
  }).join("");
}
$("range").onclick = (e) => {
  if (e.target.tagName === "BUTTON") {
    months = parseInt(e.target.textContent);
    chart();
  }
};
const explorer = "https://explorer.whitechain.io";
$("claim").href = explorer + "/address/" + drop + "/contract/write#claim";
async function api(path) {
  try {
    const r = await fetch("https://wbtsoulstats.pages.dev/api/" + path, {
      signal: AbortSignal.timeout(10500),
    });
    if (r.ok) return await r.json();
  } catch {}
  return {};
}
function star() {
  shortcuts.innerHTML = watch
    .map(
      (v) =>
        `<button data-soul="${v}" aria-current="${v === id}">#${v}</button>`,
    )
    .join("");
  $("watch").setAttribute("aria-label", "Watchlist (" + watch.length + ")");

  $("save").setAttribute("aria-pressed", watch.includes(id));
  $("save").title = watch.includes(id)
    ? "Remove from watchlist"
    : "Add to watchlist";
}
let historyRequest;
const historyPanel = $("history"),
  historyBody = $("history-body");
async function openHistory() {
  historyRequest?.abort();
  if (!historyPanel.open || !data) return;
  historyRequest = new AbortController();
  const signal = historyRequest.signal;
  historyBody.setAttribute("aria-busy", "true");
  historyBody.textContent = "Loading Whitechain events and WhiteBIT prices…";
  try {
    const { showHistory } = await import("./history.js");
    if (!signal.aborted) await showHistory(historyBody, data, signal);
  } catch {
    if (!signal.aborted)
      historyBody.innerHTML =
        'History unavailable. <button id="retry">Try again</button>';
  } finally {
    if (!signal.aborted) historyBody.setAttribute("aria-busy", "false");
  }
}
historyPanel.ontoggle = openHistory;
historyBody.onclick = (e) => {
  if (e.target.id === "retry") openHistory();
};
async function load(value) {
  if (!valid(value)) {
    toast("Enter a positive numeric Soul ID");
    return;
  }
  const run = ++request;
  historyRequest?.abort();
  historyPanel.open = false;
  historyPanel.hidden = true;
  historyBody.replaceChildren();
  if (value !== id) claimed = undefined;
  checkingTotal = true;
  id = value;
  data = null;
  $("name").textContent = "Soul #" + id;
  $("explorer").href = explorer + "/soul/" + id;
  history.replaceState(null, "", "?soulid=" + id);
  $("notice").textContent = "Reading Whitechain…";
  $("time").textContent = "";
  $("refresh").disabled = true;
  star();
  render();
  api("soul-claimed?soulId=" + id).then((r) => {
    if (run !== request) return;
    claimed = Number.isFinite(r.claimed) ? r.claimed : undefined;
    checkingTotal = false;
    render();
  });
  api("wbt-price").then((r) => {
    if (run === request) {
      price = r.price;
      render();
    }
  });
  try {
    const result = await read(id);
    if (run !== request) return;
    if (!result) {
      $("notice").textContent = "Soul not found. Check the ID and try again.";
      return;
    }
    data = result;
    historyPanel.hidden = false;
    data.loadedAt = performance.now();
    save("saved_soul_id", id);
    $("notice").textContent = "";
    $("time").textContent =
      "Updated " + new Date(data.now * 1000).toLocaleTimeString();
    render();
  } catch {
    if (run === request)
      $("notice").textContent = "Whitechain unavailable. Refresh to retry.";
  } finally {
    if (run === request) $("refresh").disabled = false;
  }
}
$("search").onsubmit = (e) => {
  e.preventDefault();
  const v = $("query").value.trim().replace(/^#?0*/, "");
  if (valid(v)) {
    $("query").value = "";
    $("query").blur();
  }
  load(v);
};
$("refresh").onclick = () => load(id);
$("share").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast("Link copied");
  } catch {
    prompt("Copy link", location.href);
  }
};
$("save").onclick = () => {
  const next = watch.includes(id)
    ? watch.filter((v) => v !== id)
    : [id, ...watch];
  if (!save(watchKey, JSON.stringify(next))) return;
  watch = next;
  star();
  toast(watch.includes(id) ? "Added to watchlist" : "Removed from watchlist");
};
const modal = document.querySelector("dialog");
$("close").onclick = () => modal.close();
function dialog(title, html) {
  $("title").textContent = title;
  $("content").innerHTML = html;
  if (!modal.open) modal.showModal();
}
function manage(tiles) {
  const entries = tiles ? order : watch;
  dialog(
    tiles ? "Card order" : "Watchlist",
    entries
      .map(
        (v, i) =>
          `<div class="row">${tiles ? titles[v] : `<button data-action="open">Soul #${v}</button>`}<span class="spacer"></span><button data-action="up" title="Move up" ${i ? "" : "disabled"}>↑</button><button data-action="down" title="Move down" ${i === entries.length - 1 ? "disabled" : ""}>↓</button>${tiles ? "" : '<button data-action="remove" title="Remove">×</button>'}</div>`,
      )
      .join("") ||
      "<p>Use the star next to a Soul ID to save it here. Your list is stored in this browser for this site only.</p>",
  );
  Array.from($("content").children).forEach(
    (row, i) =>
      (row.onclick = (e) => {
        const action = e.target.dataset.action;
        if (!action) return;
        if (action === "open") {
          modal.close();
          load(entries[i]);
          return;
        }
        if (action === "remove") entries.splice(i, 1);
        else {
          const j = i + (action === "up" ? -1 : 1);
          [entries[i], entries[j]] = [entries[j], entries[i]];
        }
        save(tiles ? orderKey : watchKey, JSON.stringify(entries));
        star();
        render();
        manage(tiles);
      }),
  );
}
$("watch").onclick = () => manage(false);
$("layout").onclick = () => manage(true);
$("network").onclick = async () => {
  dialog(
    "Whitechain",
    '<p id="last">Loading latest Soul ID…</p><p>Search any Soul ID from the dashboard to view its hold level and rewards.</p>',
  );
  const last = $("last");
  try {
    last.textContent = "Latest registered Soul #" + (await latest());
  } catch {
    last.textContent = "Latest Soul ID unavailable";
  }
};
const initial =
  new URLSearchParams(location.search).get("soulid") || get("saved_soul_id");
load(valid(initial) ? initial : "1");
