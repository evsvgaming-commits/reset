// Stand-in for the Supabase API: password login for one fake user, and a proxy
// to PostgREST. Local testing only. Started by up.sh.
import { createHmac } from "node:crypto";
import http from "node:http";

const PORT = 54321;
const REST = "http://127.0.0.1:54331";
const SECRET = process.env.JWT_SECRET;
const USER = {
  id: "00000000-0000-0000-0000-0000000000aa",
  aud: "authenticated", role: "authenticated", email: "test@reset.invalid",
  app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
};
const PASSWORD = "test-password-123";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt() {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, role: "authenticated", aud: "authenticated", email: USER.email, iat: now, exp: now + 86400 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const session = () => ({
  access_token: jwt(), token_type: "bearer", expires_in: 86400,
  expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: "r", user: USER,
});

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

http.createServer(async (req, res) => {
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json", ...CORS }); res.end(JSON.stringify(body)); };
  if (req.method === "OPTIONS") return send(200, {});
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);

  if (req.url.startsWith("/auth/v1/token")) {
    const { email, password, refresh_token } = JSON.parse(raw);
    if (refresh_token || (email === USER.email && password === PASSWORD)) return send(200, session());
    return send(400, { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" });
  }
  if (req.url.startsWith("/auth/v1/user")) return send(200, USER);
  if (req.url.startsWith("/auth/v1/")) return send(200, {});

  if (req.url.startsWith("/rest/v1/")) {
    const headers = { ...req.headers };
    for (const h of ["host", "connection", "content-length", "transfer-encoding"]) delete headers[h];
    // A key that is not a user token means anon.
    if (!/^Bearer ey/.test(headers.authorization ?? "")) delete headers.authorization;
    const r = await fetch(REST + req.url.slice("/rest/v1".length), {
      method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : raw,
    });
    const body = Buffer.from(await r.arrayBuffer());
    const out = { ...CORS };
    for (const h of ["content-type", "content-range"]) if (r.headers.get(h)) out[h] = r.headers.get(h);
    res.writeHead(r.status, out);
    return res.end(body);
  }
  send(404, {});
}).listen(PORT, () => console.log(`gateway on ${PORT}`));
