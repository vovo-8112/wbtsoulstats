const day = 86400;
async function fetchSource(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!res.ok) throw Error("Source unavailable");
  return res;
}

export function holdEvents(html) {
  const points = [];
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const text = row.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    if (!text.includes("Hold amount")) continue;
    const change = text.match(
      /Hold amount changed from ([\d,.]+) WBT to ([\d,.]+) WBT/,
    );
    const date = row.match(/title="([^"]+ UTC)"/)?.[1];
    const time = Date.parse(date) / 1000;
    if (!change || !Number.isFinite(time)) throw Error("Unknown event");
    const [before, after] = change
      .slice(1)
      .map((v) => Number(v.replaceAll(",", "")));
    if (!Number.isFinite(before + after)) throw Error("Invalid balance");
    points.push([time, after, before]);
  }
  // Explorer lists newest first. Preserve the final update within each block.
  points.reverse().sort((a, b) => a[0] - b[0]);
  if (points.some((p, i) => i && p[2] !== points[i - 1][1]))
    throw Error("Incomplete events");
  return points.map(([time, amount]) => [time, amount]);
}

async function prices() {
  const result = new Map();
  let end = "";
  for (let page = 0; page < 4; page++) {
    const res = await fetchSource(
      "https://whitebit.com/api/v1/public/kline?market=WBT_USDT&interval=1d&limit=1440" +
        end,
    );
    const body = await res.json();
    if (!body.success || !Array.isArray(body.result)) throw Error("No candles");
    for (const [time, , close] of body.result) {
      if (
        !Number.isInteger(time) ||
        time % day ||
        !(Number(close) > 0) ||
        !Number.isFinite(Number(close))
      )
        throw Error("Invalid candle");
      if (time + day <= Date.now() / 1000) result.set(time, Number(close));
    }
    if (body.result.length < 1440) break;
    end = "&end=" + (body.result[0][0] - 1);
  }
  if (!result.size) throw Error("No closes");
  return [...result].sort((a, b) => a[0] - b[0]);
}
export async function onRequestGet({ request }) {
  const id = new URL(request.url).searchParams.get("soulId");
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  };
  if (!/^[1-9]\d{0,77}$/.test(id) || BigInt(id) >= 2n ** 256n)
    return Response.json({ error: "Invalid ID" }, { headers, status: 400 });
  const [holds, closes] = await Promise.allSettled([
    fetchSource("https://explorer.whitechain.io/soul/" + id + "?tab=events")
      .then((r) => r.text())
      .then(holdEvents),
    prices(),
  ]);
  return Response.json(
    { events: holds.value ?? null, prices: closes.value ?? null },
    { headers },
  );
}
