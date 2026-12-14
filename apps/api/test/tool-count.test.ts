import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { setup } from "./helpers.js";

it("registers the documented number of tools (docs/MCP.md)", async () => {
  const h = setup();
  const count = async (scopes: ("read" | "simulate" | "write")[], canWrite: boolean) => {
    const server = createMcpServer({ services: h.services, scopes, canWrite });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "t", version: "1" });
    await Promise.all([server.connect(a), c.connect(b)]);
    const t = (await c.listTools()).tools;
    await c.close();
    return { total: t.length, readOnly: t.filter((x) => x.annotations?.readOnlyHint).length };
  };
  const all = await count(["read", "simulate", "write"], true);
  const read = await count(["read", "simulate"], false);
  expect(all).toEqual({ total: 63, readOnly: 32 });
  expect(read.total).toBe(40);
  // The registry groups tools by key scope. A read key can also start calculation jobs.
  const manifest = JSON.parse(
    readFileSync(new URL("../../../server.json", import.meta.url), "utf8"),
  );
  expect(manifest._meta["io.modelcontextprotocol.registry/publisher-provided"].tools).toEqual({
    readOnly: read.total,
    write: all.total - read.total,
  });
  h.close();
});
