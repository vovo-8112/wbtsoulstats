import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "./functions/api/soul-claimed.js";
const request = new Request(
  "https://example.org/api/soul-claimed?soulId=21187",
);
test("reads split aggregate and cancels before event table", async (t) => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) {
      for (const part of [
        '<span aria-label="Sum of all Soul',
        'Drop rewards claimed by this Soul."><svg></svg></span></span></div><div>1,022.',
        "43 WBT</div>",
      ])
        c.enqueue(new TextEncoder().encode(part));
    },
    cancel() {
      cancelled = true;
    },
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://explorer.whitechain.io/soul/21187");
    return new Response(stream);
  });
  const r = await onRequestGet({ request });
  assert.deepEqual(await r.json(), { claimed: 1022.43 });
  assert.ok(cancelled);
});
test("missing total never becomes a zero or unrelated amount", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("<div>0 WBT</div>"),
  );
  assert.equal((await onRequestGet({ request })).status, 502);
});
