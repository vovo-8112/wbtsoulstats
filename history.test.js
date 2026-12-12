import { test } from "node:test";
import assert from "node:assert/strict";
import { series } from "./public/history.js";
import { holdEvents, onRequestGet } from "./functions/api/history.js";
const row = (from, to) =>
  `<tr><td><span title="Oct 29, 2026, 15:33:07 UTC">1mo ago</span></td><td>Attribute <b>Hold amount</b> changed from ${from} WBT to ${to} WBT</td></tr>`;
test("Explorer order, thousands separator and real zero", () => {
  assert.deepEqual(holdEvents(row("1,000", 0) + row(250, "1,000")), [
    [1793287987, 1000],
    [1793287987, 0],
  ]);
  assert.throws(() => holdEvents(row(5, 1) + row(4, 3)));
});
test("daily joins use UTC closes, do not infer missing prices or balances", () => {
  const d = 86400;
  const result = series(
    [
      [d + 1, 10],
      [2 * d, 0],
    ],
    [
      [0, 7],
      [d, 2],
      [3 * d, 5],
    ],
    4 * d + 10,
    4,
  );
  assert.deepEqual(result, [
    [0, null, 7, null],
    [d, 10, 2, 20],
    [2 * d, 0, null, null],
    [3 * d, 0, 5, 0],
  ]);
  assert.deepEqual(series([[d, 12]], null, 4 * d, 1), [
    [3 * d, 12, null, null],
  ]);
  assert.deepEqual(series(null, [[2 * d, 3]], 3 * d, 0), [
    [2 * d, null, 3, null],
  ]);
});
test("reject invalid Soul IDs before upstream fetch", async () => {
  const response = await onRequestGet({
    request: new Request("https://example.org/?soulId=0"),
  });
  assert.equal(response.status, 400);
});
