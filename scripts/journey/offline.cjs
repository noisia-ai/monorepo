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
  if (url.href === "https://api.anthropic.com/v1/messages/count_tokens") {
    const body = JSON.parse(init?.body ?? (await input.clone().text()));
    if(!body.tools?.some(t=>t.name==="build_brand_os_suggestions"))throw Error("unexpected_estimate");
    return Response.json({input_tokens:400});
  }
  if (url.href === "https://api.anthropic.com/v1/messages") {
    const body = JSON.parse(init?.body ?? (await input.clone().text()));
    if(body.tools?.some(t=>t.name==="build_brand_os_suggestions")){
      return Response.json({stop_reason:"tool_use",usage:{input_tokens:400,output_tokens:210,server_tool_use:{web_search_requests:1}},
        content:[{type:"web_search_tool_result",content:[{type:"web_search_result",title:"Directory",url:"https://shop.example.test/about"}]},
          {type:"tool_use",name:"build_brand_os_suggestions",input:{
            strategic_description:"Local grocery store in Guadalajara, Mexico.",aliases:[],competitors:["Rival "+/Demo (ab[a-f0-9]{6})/u.exec(body.messages[0].content)[1]],
            knowledge_base_notes:"Retail. Grocery.",research_assumptions:[]}}]});
    }
    if(body.output_config?.format?.schema?.properties?.chapters){
      return require("./writer.cjs")(body);
    }
    throw Error("unexpected_model_request");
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
