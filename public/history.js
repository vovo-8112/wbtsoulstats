const day = 86400;
export function series(events, prices, now, days) {
  const today = Math.floor(now / day) * day;
  const last = today - day;
  const start = days
    ? last - (days - 1) * day
    : Math.min(events?.[0]?.[0] ?? today, prices?.[0]?.[0] ?? today);
  const rows = [];
  const priceMap = new Map(prices);
  let index = 0,
    hold = null;
  for (let t = Math.floor(start / day) * day; t <= last; t += day) {
    while (index < events?.length && events[index][0] < t + day)
      hold = events[index++][1];
    const price = priceMap.get(t) ?? null;
    rows.push([
      t,
      hold,
      price,
      hold == null || price == null ? null : hold * price,
    ]);
  }
  return rows;
}

const labels = ["WBT on hold", "WBT price", "Hold value"];
const units = ["WBT", "USDT", "USDT"];
const date = (t) =>
  new Date(t * 1000).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const format = (n) =>
  n == null
    ? "—"
    : n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });
function plot(rows, col) {
  const values = rows.map((r) => r[col]).filter((n) => n != null);
  if (!values.length) return "<small>No data for this period</small>";
  const low = Math.min(...values),
    high = Math.max(...values);
  let path = "",
    connected = false;
  for (const [i, row] of rows.entries()) {
    const n = row[col];
    if (n == null) {
      connected = false;
      continue;
    }
    const x = ((1000 * i) / Math.max(rows.length - 1, 1)).toFixed(2);
    const y =
      high === low ? 50 : (94 - (88 * (n - low)) / (high - low)).toFixed(2);
    path += connected
      ? col === 1
        ? "H" + x + "V" + y
        : "L" + x + " " + y
      : "M" + x + " " + y + "h0.1";
    connected = true;
  }
  return `<div class="trace"><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="${path}"/></svg><i></i></div><small>${low === high ? "Unchanged · " + format(low) : "Low " + format(low) + " · High " + format(high)}</small>`;
}
export async function showHistory(box, soul, signal) {
  const response = await fetch(
    "https://wbtsoulstats.pages.dev/api/history?soulId=" + soul.id,
    { signal },
  );
  if (!response.ok) throw Error("History unavailable");
  const { events, prices } = await response.json();
  if (signal.aborted) return;
  if (!events?.length && !prices?.length) throw Error("History unavailable");
  const holds =
    events?.length && Math.abs(events.at(-1)[1] - soul.current_hold) < 0.011
      ? events
      : null;
  box.innerHTML = `<div class="ranges">${[7, 30, 90, 365, 0].map((days, i) => `<button data-days="${days}">${["7D", "1M", "3M", "1Y", "ALL"][i]}</button>`).join("")}</div>
 <div id="plots"></div>
 <small>Daily closes in UTC · WhiteBIT prices${prices?.length ? " through " + date(prices.at(-1)[0][0]) : " unavailable"}. ${holds ? "Whitechain Explorer balances are rounded. Hold value is an estimate." : "No verified hold history available."} Drag across a chart to inspect a day.</small>
 <button id="retry">Reload history</button>`;
  const plots = box.querySelector("#plots");
  function select(days) {
    for (const b of box.querySelectorAll("[data-days]"))
      b.setAttribute("aria-pressed", Number(b.dataset.days) === days);
    const rows = series(holds, prices, soul.now, days);
    if (!rows.length) {
      plots.textContent = "No completed days yet.";
      return;
    }
    plots.innerHTML =
      `<div class="axis"><small>${date(rows[0][0])}</small><strong></strong><small>${date(rows.at(-1)[0])}</small></div>` +
      labels
        .map(
          (label, i) =>
            `<div class="trend"><div class="row">${label}<span class="spacer"></span><b></b></div>${plot(rows, i + 1)}</div>`,
        )
        .join("") +
      `<input type="range" min="0" max="${rows.length - 1}" aria-label="Inspect date">`;
    const slider = plots.querySelector("input");
    function inspect(i) {
      const row = rows[i];
      slider.value = i;
      slider.setAttribute("aria-valuetext", date(row[0]));
      plots.querySelector("strong").textContent = date(row[0]);
      plots.style.setProperty(
        "--cursor",
        (100 * i) / Math.max(rows.length - 1, 1) + "%",
      );
      plots
        .querySelectorAll("b")
        .forEach(
          (b, j) => (b.textContent = format(row[j + 1]) + " " + units[j]),
        );
    }
    slider.oninput = () => inspect(Number(slider.value));
    for (const el of plots.querySelectorAll(".trace")) {
      el.onpointerdown = el.onpointermove = (e) => {
        const rect = el.getBoundingClientRect();
        inspect(
          Math.round(
            Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) *
              (rows.length - 1),
          ),
        );
      };
    }
    const lastPrice = rows.findLastIndex((row) => row[2] != null);
    inspect(lastPrice < 0 ? rows.length - 1 : lastPrice);
  }
  for (const b of box.querySelectorAll("[data-days]"))
    b.onclick = () => select(Number(b.dataset.days));
  select(365);
}
