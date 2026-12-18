// Run from apps/studio. Only the identity provider and Redis are synthetic.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { chromium, webkit } from "playwright";
import { createKindeSessionRefreshRoute } from "../../apps/studio/src/lib/auth/kinde-session-refresh-route.ts";

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  for (const external of [false, true]) {
    let exchanges = 0, state;
    const expired = "e30.eyJleHAiOjF9.test";
    const GET = createKindeSessionRefreshRoute({
      create_sdk: async () => ({
        getAccessTokenRaw: async () => expired,
        refreshTokens: async () => { exchanges++; return "rotated"; }
      }),
      create_owner: () => "owner",
      now: () => new Date(),
      sleep: async () => {},
      resolve_configuration: () => ({ derive_barrier_key: () => "key", ttl_ms: 60000 }),
      create_barrier: () => ({
        acquire: async () => ({ acquired: !state, record: { state } }),
        transition: async input => { state = input.state; return true; }
      })
    });
    const server = createServer(async (req, res) => {
      if (req.url === "/outside") return res.writeHead(200, {"Content-Type":"text/html"}).end(`<a href="${origin}/">Open</a>`);
      if (req.url === "/") {
        if (req.headers.cookie === "session=valid") return res.end("Studio home");
        if (req.headers.cookie !== "session=" + expired) return res.writeHead(401).end();
        return res.writeHead(303, {location:"/auth/session/refresh?next=%2F"}).end();
      }
      if (!req.url.startsWith("/auth/session/refresh")) return res.writeHead(404).end();
      const result = await GET(new Request(origin + req.url, {headers: req.headers}));
      if (result.status === 303) res.setHeader("Set-Cookie", "session=valid; Path=/; HttpOnly");
      res.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    const page = await browser.newPage({ locale:"es-MX" });
    page.setDefaultTimeout(5000);
    try {
      await page.context().addCookies([{name:"session",value:expired,url:origin, httpOnly:true, sameSite:"Lax"}]);
      if (external) {
        await page.goto(origin.replace("127.0.0.1","localhost") + "/outside");
        await page.getByText("Open").click();
        await page.getByText("Continuar a Noisia Studio").waitFor();
        assert.equal(exchanges, 0);
        await page.getByRole("link").click();
      } else await page.goto(origin);
      await page.getByText("Studio home").waitFor();
      assert.equal(exchanges, 1);
      console.log(engine.name(), external ? "external link" : "address bar", "ok");
    } finally {
      await page.close();
      server.close();
    }
  }
  await browser.close();
}
