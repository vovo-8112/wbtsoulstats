export async function onRequestGet({ request }) {
  const soulId = new URL(request.url).searchParams.get("soulId");
  if (
    !soulId ||
    !/^[1-9][0-9]{0,77}$/.test(soulId) ||
    BigInt(soulId) >= 1n << 256n
  ) {
    return Response.json(
      { error: "Invalid Soul ID" },
      { status: 400, headers: { "Access-Control-Allow-Origin": "*" } },
    );
  }

  try {
    const response = await fetch(
      `https://explorer.whitechain.io/soul/${soulId}`,
      { signal: AbortSignal.timeout(7000) },
    );
    if (!response.ok) throw new Error("Whitechain Explorer unavailable");

    const claimed = await readClaimed(response.body);
    return Response.json(
      { claimed },
      {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=60",
        },
      },
    );
  } catch {
    return Response.json(
      { error: "Claimed total unavailable" },
      { status: 502, headers: { "Access-Control-Allow-Origin": "*" } },
    );
  }
}

// The summary is streamed before the rest of the page. Stop at the
// aggregate instead of downloading the event table and hydration data.
async function readClaimed(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const marker =
    'aria-label="Sum of all SoulDrop rewards claimed by this Soul."';
  let buffer = "",
    found = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (!found) {
        const pos = buffer.indexOf(marker);
        if (pos === -1) {
          buffer = buffer.slice(-marker.length);
          continue;
        }
        buffer = buffer.slice(pos + marker.length);
        found = true;
      }
      const match = buffer.match(
        /^[^>]*>[\s\S]*?<\/span><\/span><\/div>\s*<div[^>]*>\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s+WBT\s*<\/div>/,
      );
      if (match) {
        const claimed = Number(match[1].replaceAll(",", ""));
        if (Number.isFinite(claimed)) return claimed;
      }
      if (buffer.length > 16384) break;
    }
    throw Error("Claimed total unavailable");
  } finally {
    reader.cancel().catch(() => {});
  }
}
