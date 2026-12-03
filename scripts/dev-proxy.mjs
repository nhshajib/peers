// Local stand-in for the Supabase gateway: routes /functions/v1/<name> to the locally
// served edge function. Dev only. Usage: node scripts/dev-proxy.mjs <listenPort> <basePort>
import http from "node:http";

const listen = Number(process.argv[2] ?? 54321);
const base = Number(process.argv[3] ?? 18800);
const ports = { "student-auth": base, "student-api": base + 1, "student-booking": base + 2 };

http
  .createServer((req, res) => {
    const m = /^\/functions\/v1\/([a-z-]+)/.exec(req.url ?? "");
    const port = m && ports[m[1]];
    if (!port) {
      res.writeHead(404, { "content-type": "application/json", "access-control-allow-origin": req.headers.origin ?? "*" });
      res.end(JSON.stringify({ ok: false, error: { code: "not_served_locally", message: `${m?.[1] ?? req.url} is not served by the local dev backend` } }));
      return;
    }
    const up = http.request(
      { host: "127.0.0.1", port, path: "/", method: req.method, headers: { ...req.headers, host: `127.0.0.1:${port}`, "x-real-ip": "127.0.0.1" } },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on("error", () => {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: { code: "upstream_down", message: "local function not running" } }));
    });
    req.pipe(up);
  })
  .listen(listen, "127.0.0.1", () => console.log(`dev gateway on http://127.0.0.1:${listen} -> ${JSON.stringify(ports)}`));
