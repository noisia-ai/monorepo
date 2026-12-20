export const documentPolicy = "default-src 'none'; script-src 'none'; connect-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

// The sealed renderer is the sole producer. Permit exactly its three metadata
// tags, so refresh directives cannot be smuggled in with character references.
export const studyHead = (language: "es-MX" | "en-US") =>
  `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${documentPolicy}"><meta name="viewport" content="width=device-width">`;

const heads = [studyHead("en-US"), studyHead("es-MX")];
export function assertSealedDocument(html: string) {
  const head = heads.find(prefix => html.startsWith(prefix));
  if (!head ||
    /<(?:script|meta|link|iframe|object|form|embed|base)\b|\bxlink:href\s*=/iu.test(html.slice(head.length)))
    throw Error("unsealed_study_document");
}

// Only opt in on production hosts that include Studio sources and the TS loader.
export const galleryRenderEnabled = () =>
  process.env.NODE_ENV !== "production" || process.env.NOISIA_STUDY_GALLERY_RENDER === "1";
