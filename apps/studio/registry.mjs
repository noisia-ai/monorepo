// Serve only the explicitly listed components, in memory, to a local shadcn client.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const registry = JSON.parse(read("registry.json"));
const routes = new Map([["/r/registry.json",JSON.stringify(registry)]]);
for (const item of registry.items) {
  const files = item.files.map(file => {
    if (!/^src\/(components\/ui\/(primitives\/)?[\w-]+|lib\/utils)\.(tsx?|css)$/.test(file.path) || file.path !== file.target) {
      throw Error("Unexpected registry file");
    }
    return {...file,content:read(file.path)};
  });
  routes.set("/r/"+item.name+".json",JSON.stringify({...item,files,$schema:"https://ui.shadcn.com/schema/registry-item.json"}));
}
if (!process.argv.includes("--check")) {
  createServer((req,res)=>{
    const data = req.headers.host === "127.0.0.1:4178" && !req.headers.origin && req.method === "GET" && routes.get(req.url);
    res.writeHead(data?200:404, {"Content-Type":"application/json","Cache-Control":"no-store","Cross-Origin-Resource-Policy":"same-origin"});
    res.end(data || "{}");
  }).listen(4178,"127.0.0.1");
}
