/**
 * A budget for the text every MCP client loads before its first call: each tool's description plus every
 * description inside its input schema, as `listTools` returns them. Agents pay for this text in context and
 * latency on every session, and it only grows one sentence at a time, so it is pinned here. If a change needs
 * more room, shorten something else first; raise the budget only on purpose, and say why in the pull request.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { setup } from "./helpers.js";

/** Characters of every `description` string in a JSON schema, at any depth. */
function schemaDescriptionChars(node: unknown): number {
  if (Array.isArray(node)) return node.reduce((s: number, n) => s + schemaDescriptionChars(n), 0);
  if (!node || typeof node !== "object") return 0;
  let n = 0;
  for (const [k, v] of Object.entries(node))
    n += k === "description" && typeof v === "string" ? v.length : schemaDescriptionChars(v);
  return n;
}

/** 33,776 characters when set (down from 36,213 before the descriptions were tightened), plus a little room. */
const BUDGET = 34_500;

it("keeps the tool descriptions within their budget", async () => {
  const h = setup();
  const server = createMcpServer({
    services: h.services,
    scopes: ["read", "simulate", "write"],
    canWrite: true,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "t", version: "1" });
  await Promise.all([server.connect(a), c.connect(b)]);
  const tools = (await c.listTools()).tools;
  await c.close();
  h.close();
  const descriptions = tools.reduce((s, t) => s + (t.description?.length ?? 0), 0);
  const schemas = tools.reduce((s, t) => s + schemaDescriptionChars(t.inputSchema), 0);
  expect(tools).toHaveLength(61);
  expect(
    descriptions + schemas,
    `descriptions ${descriptions} + schemas ${schemas}`,
  ).toBeLessThanOrEqual(BUDGET);
});
