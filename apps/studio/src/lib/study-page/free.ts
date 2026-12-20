// Parse a deliberately small, balanced subset and rebuild every tag. Anything
// else becomes inert text. No browser parser is needed on the server.
const tags = new Set(["div","section","span","strong","em","b","i","p","br","small","h2","h3","h4","ul","ol","li","blockquote","table","thead","tbody","tr","th","td"]);
const classes = new Set(["study-accent","study-muted","study-lead","study-grid","study-note"]);
// Preserve references in text nodes only. The HTML parser decodes these
// once as characters, never as start tags or attribute values.
const escape = (text: string) => text
  .replace(/&(?!(?:[a-z][a-z0-9]*|#[0-9]+|#x[0-9a-f]+);)/gi, "&amp;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export const freePolicy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
export function sanitizeFree(input: string) {
  if (input.length > 40000) throw Error("free_too_long");
  const stack: string[] = [];
  const output: string[] = [];
  let pos = 0;
  while (pos < input.length) {
    const start = input.indexOf("<", pos);
    if (start < 0) { output.push(escape(input.slice(pos))); break; }
    output.push(escape(input.slice(pos, start)));
    const end = input.indexOf(">", start + 1);
    if (end < 0) { output.push(escape(input.slice(start))); break; }
    pos = end + 1;
    const tag = /^<(\/?)([a-z][a-z0-9]*)(?:\s+class=(?:"([a-z -]+)"|'([a-z -]+)'))?\s*\/?\s*>$/i.exec(input.slice(start, pos));
    if (!tag) continue;
    const name = tag[2]!.toLowerCase();
    if (!tags.has(name)) continue;
    if (tag[1]) {
      if (stack.at(-1) === name) output.push("</" + stack.pop() + ">");
      continue;
    }
    if (stack.length >= 24) throw Error("free_too_deep");
    const allowed = (tag[3] ?? tag[4] ?? "").split(" ").filter(value => classes.has(value));
    output.push("<" + name + (allowed.length ? ' class="' + allowed.join(" ") + '"' : "") + ">");
    if (name !== "br") stack.push(name);
  }
  while (stack.length) output.push("</" + stack.pop() + ">");
  return output.join("");
}
