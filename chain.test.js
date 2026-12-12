import test from "node:test";
import assert from "node:assert/strict";
import { valid, read, period } from "./public/chain.js";
const timestamp = (s) => BigInt(Date.parse(s + "Z") / 1000);
const hex = (n) => "0x" + n.toString(16).padStart(64, "0");
const updated = timestamp("2026-06-30T09:22:58");
function setup(
  t,
  {
    hold = 40650884980000000000n,
    exists = 1n,
    claim = timestamp("2026-06-30T09:19:00"),
    broken = false,
  } = {},
) {
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    const req = JSON.parse(body);
    if (!Array.isArray(req))
      return Response.json({
        result: {
          number: "0x123",
          timestamp: hex(timestamp("2026-10-29T14:00:00")),
        },
      });
    for (const item of req) assert.equal(item.params[1], "0x123");
    const values =
      req.length === 1
        ? [1053578705n]
        : [2184121374088890271n, claim, hold << 96n, updated, exists];
    return Response.json(
      values.map((n, id) => ({ id, result: broken ? "0x" : hex(n) })).reverse(),
    );
  });
}
test("matches archived Flutter fixture and uses the scheduled rate", async (t) => {
  setup(t);
  const result = await read("21147");
  assert.equal(result.level, 1);
  assert.equal(result.current_hold, 40.65088498);
  assert.equal(result.rate, 1.053578705);
  assert.equal(result.end, Number(timestamp("2026-11-27T09:22:58")));
  assert.ok(Math.abs(result.next_reward - 0.45130050523207743) < 1e-12);
  const call = JSON.parse(fetch.mock.calls[2].arguments[1].body)[0];
  assert.equal(
    call.params[0].data,
    "0xd898cd53" + hex(1n).slice(2) + hex(BigInt(result.end)).slice(2),
  );
  assert.ok(result.forecast[11] > 12 * result.next_reward);
});
test("claim resets period and threshold is inclusive", async (t) => {
  const claim = timestamp("2026-10-20T09:00:00");
  setup(t, { claim, hold: 200n * 10n ** 18n });
  const result = await read("21147");
  assert.equal(result.end, Number(claim) + period);
  assert.equal(result.level, 2);
});
test("empty hold skips rate query", async (t) => {
  setup(t, { hold: 0n });
  assert.equal((await read("1")).end, null);
  assert.equal(fetch.mock.callCount(), 2);
});
test("unregistered Soul", async (t) => {
  setup(t, { exists: 0n });
  assert.equal(await read("1"), null);
});
test("malformed reply cannot produce zero balances", async (t) => {
  setup(t, { broken: true });
  await assert.rejects(read("1"));
});
test("uint256 validation", () => {
  for (const id of ["0", "-1", "1.5", String(2n ** 256n)])
    assert.ok(!valid(id));
  assert.ok(valid(String(2n ** 256n - 1n)));
});
