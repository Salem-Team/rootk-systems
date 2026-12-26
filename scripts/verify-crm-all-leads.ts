/**
 * Lead lists load every page, not just the first 100 rows (stubbed API, no live DB).
 * Run: npx tsx scripts/verify-crm-all-leads.ts
 */
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_DATA_SOURCE = "api";
process.env.NEXT_PUBLIC_API_BASE_URL = "http://crm.test/api";

const rows = Array.from({ length: 257 }, (_, i) => ({ id: `l${i}`, name: `L${i}`, phone: `+2010${10000000 + i}` }));
let requests = 0;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  requests += 1;
  const url = new URL(String(input instanceof Request ? input.url : input), "http://crm.test");
  const page = Number(url.searchParams.get("page"));
  const pageSize = Math.min(100, Number(url.searchParams.get("pageSize")));
  const data = {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    total: rows.length,
    page,
    pageSize,
    totalPages: Math.ceil(rows.length / pageSize),
  };
  return new Response(JSON.stringify({ success: true, data }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

async function main() {
  const { getAllCrmLeads } = await import("../src/services/crm/crm-leads.service");
  const res = await getAllCrmLeads({ recordType: "lead" });
  assert.equal(res.success, true, JSON.stringify(res));
  assert.equal(res.data.length, 257);
  assert.equal(new Set(res.data.map((l) => l.id)).size, 257);
  assert.equal(requests, 3);
  console.log("CRM all-leads paging verify passed.");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
