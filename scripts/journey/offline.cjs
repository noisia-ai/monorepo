// Preload for this test process and its loopback-only children.
const net = require("node:net");
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first.host : typeof args[1] === "string" ? args[1] : undefined;
  if (host && !["127.0.0.1", "localhost", "::1"].includes(host)) throw Error("nonlocal_socket_forbidden");
  return original.apply(this, args);
};
const local = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (url.href === "https://api.anthropic.com/v1/messages") {
    const body = JSON.parse(init?.body ?? (await input.clone().text()));
    if(body.output_config?.format?.schema?.properties?.chapters){
      return require("./writer.cjs")(body);
    }
    if (!body.output_config?.format?.schema?.properties?.intent) throw Error("unexpected_model_request");
    // Only plan the intent. All values in the answer must come from Studio.
    return Response.json({
      id: crypto.randomUUID(),
      stop_reason: "end_turn",
      usage: { input_tokens: 40, output_tokens: 12 },
      content: [
        {
          type: "text",
          text: JSON.stringify({ intent: "summary", network: "", period: "screen", term: "", country: "" }),
        },
      ],
    });
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw Error("nonlocal_fetch_forbidden");
  return local(input, init);
};

// Only the disposable Next server. Exercise both failure paths once before
// the real publication, without adding test switches to Studio.
if (process.argv[2] === "start") {
  const studio = require("node:module").createRequire(require("node:path").resolve("package.json"));
  const { chromium } = studio("playwright");
  const launch = chromium.launch.bind(chromium);
  let attempts = 0;
  chromium.launch = async (options) => {
    if(!require("node:fs").existsSync("simulate-print-failure"))return launch(options);
    if (++attempts === 1) throw Error("synthetic_missing_browser");
    chromium.launch = launch;
    const browser = await launch(options);
    const open = browser.newPage.bind(browser);
    browser.newPage = async (settings) => {
      const page = await open(settings);
      page.screenshot = async () => { throw Error("synthetic_conversion_failure"); };
      return page;
    };
    return browser;
  };
}
