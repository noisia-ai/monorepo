import { withStudyPage } from "./chromium";
import { studyHead } from "./policy";

// The style service downloads, cleans and stores artwork. Only rasterize the
// scoped bytes returned by assetForStudy, never fetch a URL from a document.
export async function embedArtwork(assets: Record<string,string>) {
  const vectors = Object.entries(assets).filter(([,src]) => src.startsWith("data:image/svg+xml;base64,"));
  if (!vectors.length) return assets;
  return withStudyPage(studyHead("en-US") + "</head><body></body></html>", async page => {
    const embedded = {...assets};
    for (const [id,src] of vectors) {
      embedded[id] = await page.evaluate(async url => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1920/image.naturalWidth,1080/image.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth*scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight*scale));
        canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height);
        return canvas.toDataURL("image/png");
      },src);
    }
    return embedded;
  });
}
