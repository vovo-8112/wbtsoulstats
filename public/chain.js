const address = (suffix) => "0x" + suffix.padStart(40, "0");
export const drop = address("1001");
const registry = address("2000"),
  attributes = address("2002");
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const unit = 10n ** 18n;
export const period = 30 * 86400;
export const valid = (id) =>
  typeof id === "string" &&
  /^[1-9]\d{0,77}$/.test(id) &&
  BigInt(id) < 2n ** 256n;

async function rpc(body) {
  const response = await fetch("https://rpc.whitechain.io", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw Error("RPC unavailable");
  return response.json();
}
async function calls(block, queries) {
  const rows = await rpc(
    queries.map(([to, data], id) => ({
      jsonrpc: "2.0",
      id,
      method: "eth_call",
      params: [{ to, data: "0x" + data }, block],
    })),
  );
  if (!Array.isArray(rows) || rows.length !== queries.length)
    throw Error("Incomplete RPC response");
  return rows
    .sort((a, b) => a.id - b.id)
    .map(({ id, result, error }, i) => {
      if (id !== i || error || !/^0x[0-9a-f]{64}$/i.test(result))
        throw Error("Invalid RPC response");
      return BigInt(result);
    });
}
export async function latest() {
  return String((await calls("latest", [[registry, "31fde6cf"]]))[0]);
}
export async function read(id) {
  if (!valid(id)) throw Error("Invalid ID");
  const { result: block } = await rpc({
    jsonrpc: "2.0",
    id: 0,
    method: "eth_getBlockByNumber",
    params: ["latest", false],
  });
  const now = Number(block.timestamp);
  if (!Number.isSafeInteger(now) || !/^0x[\da-f]+$/i.test(block.number))
    throw Error("Invalid block");
  const key = word(id),
    attr = key + word("0xe6246b2c5bc67976ed6e28583e94a2a63ff36c93");
  const [available, claimedAt, raw, updated, exists] = await calls(
    block.number,
    [
      [drop, "f05d426f" + key],
      [drop, "69485f09" + key],
      [attributes, "9d867d37" + attr],
      [attributes, "f58fa64b" + attr],
      [registry, "0d1f6776" + key],
    ],
  );
  if (!exists) return null;
  if (exists !== 1n) throw Error("Invalid registry response");
  // Hold is a left-aligned bytes20. Pin the rate query to the same block.
  const hold = raw >> 96n;
  const level = [
    10, 200, 1500, 4000, 10000, 16000, 30000, 60000, 100000, 160000, 2000000,
    6000000,
  ].filter((n) => hold >= BigInt(n) * unit).length;
  let end = null,
    rate = 0n;
  if (hold && updated) {
    const start = Math.max(Number(updated), Number(claimedAt));
    if (start > now) throw Error("Invalid period");
    end = now + period - ((now - start) % period);
    [rate] = await calls(block.number, [
      [drop, "d898cd53" + word(level) + word(end)],
    ]);
  }
  const base = hold + available;
  let balance = base;
  const forecast = Array.from({ length: 12 }, () => {
    balance += (balance * rate) / 100000000000n;
    return Number(balance - base) / 1e18;
  });
  return {
    id,
    now,
    level,
    end,
    rate: Number(rate) / 1e9,
    current_hold: Number(hold) / 1e18,
    available: Number(available) / 1e18,
    next_reward: forecast[0],
    forecast,
  };
}
