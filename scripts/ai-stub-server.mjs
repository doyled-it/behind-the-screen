// A local stand-in for a model server, for trying AI drafting without a real provider.
// Usage: node scripts/ai-stub-server.mjs [--port N] [--delay ms]
// It listens on 127.0.0.1 only, prints its address, and answers with a fixed invented draft.
// It logs each request's path and whether an Authorization header was present, never its value.
import http from "node:http";

const DRAFT =
  "The party reached the ford at dusk. A ferryman named Orrin offered passage for a story instead of coins. He said the far bank had been quiet since the bells stopped.";

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const port = arg("--port", 0);
const delay = arg("--delay", 0);

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const path = (req.url ?? "").split("?")[0];
    const auth = req.headers.authorization ? "yes" : "no";
    process.stdout.write(`${req.method} ${path} auth=${auth}\n`);

    let body = null;
    if (req.method === "POST" && path === "/v1/messages") {
      body = {
        id: "msg_stub",
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: DRAFT }],
        stop_reason: "end_turn",
      };
    } else if (req.method === "POST" && path === "/v1/chat/completions") {
      body = {
        id: "chatcmpl-stub",
        object: "chat.completion",
        choices: [
          { index: 0, message: { role: "assistant", content: DRAFT }, finish_reason: "stop" },
        ],
      };
    }
    setTimeout(() => {
      res.writeHead(body ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body ?? { error: { message: "Not found" } }));
    }, delay);
  });
});

server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  process.stdout.write(`http://127.0.0.1:${address.port}\n`);
});

process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
