import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

// Multipart uploads go through the browser and are read back by both Studio
// and the real import worker. Only the external object store is replaced.
export async function storage(port = 0) {
  const parts = new Map(),
    grants = new Map();
  const server = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "x-upsert,content-type");
    res.setHeader("Access-Control-Allow-Methods", "PUT,OPTIONS");
    const finish = (status, body) => {
      res.writeHead(status);
      res.end(body);
    };
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const match = url.pathname.match(/^\/storage\/v1\/object\/(upload\/sign|authenticated)\/(.+)$/);
      if (!match) return finish(404);
      const [, method, key] = match;
      if (req.method === "OPTIONS") return finish(204);
      if (method === "upload/sign") {
        if (req.method === "POST") {
          const token = randomUUID();
          grants.set(key, token);
          return finish(200, JSON.stringify({ token }));
        }
        if (req.method !== "PUT" || !grants.has(key) || grants.get(key) !== url.searchParams.get("token"))
          return finish(403);
        const data = await new Response(req, {
          headers: { "content-type": req.headers["content-type"] },
        }).formData();
        const file = [...data.values()].find((value) => typeof value !== "string");
        parts.set(key, Buffer.from(await file.arrayBuffer()));
        grants.delete(key);
        return finish(200, "{}");
      }
      if (!parts.has(key)) return finish(404);
      const data = parts.get(key);
      res.setHeader("Content-Length", data.length);
      finish(200, req.method === "HEAD" ? undefined : data);
    } catch {
      finish(500);
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { server, parts, origin: "http://127.0.0.1:" + server.address().port };
}
