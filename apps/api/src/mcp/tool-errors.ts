import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

const replacements = new Map([
  ["explain_years", "Call explain_year without year, with fromYear and toYear."],
  ["solve_max_spending", "Call solve with kind max-spending."],
  ["goal_seek", "Call solve with kind goal-seek."],
]);

/**
 * The SDK rejects unknown names before registered handlers run, using the same error number as
 * invalid input. Preserve its text and attach recovery details for clients with a cached catalog.
 * Use the public transport boundary for both HTTP and stdio. No retired tools are registered.
 */
export class GlideworthMcpServer extends McpServer {
  override connect(transport: Transport) {
    const send = transport.send.bind(transport);
    transport.send = (message, options) => {
      if (
        "result" in message &&
        message.result.isError === true &&
        !message.result.structuredContent
      ) {
        const content = message.result.content;
        const text = Array.isArray(content) && content[0]?.type === "text" ? content[0].text : null;
        const tool =
          typeof text === "string"
            ? /^MCP error -32602: Tool ([\w.-]+) not found$/.exec(text)?.[1]
            : undefined;
        if (tool) {
          const hint = [
            "Refresh the tool list for this connection and check access.",
            replacements.get(tool),
          ]
            .filter(Boolean)
            .join(" ");
          const error = { code: "TOOL_UNAVAILABLE", message: text, hint };
          return send(
            {
              ...message,
              result: {
                ...message.result,
                structuredContent: { error },
                content: [{ type: "text", text: JSON.stringify({ error }) }],
              },
            },
            options,
          );
        }
      }
      return send(message, options);
    };
    return super.connect(transport);
  }
}
