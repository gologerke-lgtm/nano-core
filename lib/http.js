const net = require("node:net");

const STATUS_TEXT = {
  200: "OK",
  201: "Created",
  400: "Bad Request",
  404: "Not Found",
  500: "Internal Server Error",
};

function parseHttpRequest(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
  const headerEnd = text.indexOf("\r\n\r\n");
  if (headerEnd === -1) throw new Error("Incomplete HTTP headers (missing CRLF boundary)");

  const headLines = text.slice(0, headerEnd).split("\r\n");
  const [method, target, version] = headLines[0].split(" ");
  if (!method || !target || !version || !version.startsWith("HTTP/1.")) {
    throw new Error(`Malformed HTTP request line: "${headLines[0]}"`);
  }

  const headers = {};
  for (let i = 1; i < headLines.length; i++) {
    const sep = headLines[i].indexOf(":");
    if (sep === -1) continue;
    const key = headLines[i].slice(0, sep).trim().toLowerCase();
    const val = headLines[i].slice(sep + 1).trim();
    headers[key] = val;
  }

  const url = new URL(target, "http://localhost");
  const body = text.slice(headerEnd + 4);

  return {
    method: method.toUpperCase(),
    path: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    version,
    headers,
    body,
  };
}

function formatHttpResponse({ status = 200, headers = {}, body = "" }) {
  const payload = typeof body === "object" ? JSON.stringify(body) : String(body);
  const mergedHeaders = {
    "content-type": typeof body === "object" ? "application/json" : "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(payload, "utf8"),
    connection: "close",
    ...headers,
  };

  const statusLine = `HTTP/1.1 ${status} ${STATUS_TEXT[status] || "OK"}`;
  const headerBlock = Object.entries(mergedHeaders)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n");

  return `${statusLine}\r\n${headerBlock}\r\n\r\n${payload}`;
}

class NanoRawHttpServer {
  constructor() {
    this.routes = new Map(); // "METHOD /path" -> handler(req)
  }

  route(method, path, handler) {
    this.routes.set(`${method.toUpperCase()} ${path}`, handler);
    return this;
  }

  listen(port = 0, host = "127.0.0.1") {
    const server = net.createServer((socket) => {
      let buffer = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        const sepIdx = buffer.indexOf("\r\n\r\n");
        if (sepIdx === -1) return;

        try {
          const req = parseHttpRequest(buffer);
          const expectedLen = Number(req.headers["content-length"] || 0);
          if (Buffer.byteLength(req.body, "utf8") < expectedLen) return;

          const handler = this.routes.get(`${req.method} ${req.path}`);
          if (!handler) {
            socket.end(formatHttpResponse({ status: 404, body: { error: "Not Found", path: req.path } }));
            return;
          }
          const res = handler(req);
          socket.end(formatHttpResponse(res));
        } catch (err) {
          socket.end(formatHttpResponse({ status: 400, body: { error: err.message } }));
        }
      });
    });

    return new Promise((resolve) => {
      server.listen(port, host, () => resolve(server));
    });
  }
}

if (require.main === module) {
  (async () => {
    const app = new NanoRawHttpServer()
      .route("GET", "/ping", (req) => ({
        status: 200,
        body: { pong: true, query: req.query, wire: "raw-tcp-http1.1" },
      }))
      .route("POST", "/echo", (req) => ({
        status: 201,
        body: { received: JSON.parse(req.body || "{}") },
      }));

    const tcpServer = await app.listen(0);
    const { port } = tcpServer.address();

    const getRes = await fetch(`http://127.0.0.1:${port}/ping?region=nbo`);
    console.log("GET /ping ->", getRes.status, await getRes.json());

    const postRes = await fetch(`http://127.0.0.1:${port}/echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ engine: "nano-http", zeroDeps: true }),
    });
    console.log("POST /echo ->", postRes.status, await postRes.json());

    tcpServer.close();
  })();
}

module.exports = { NanoRawHttpServer, parseHttpRequest, formatHttpResponse };
