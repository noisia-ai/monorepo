import { styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import { photoInventory, dispatchedPhotos } from "@noisia/db/study-book/style-assets";
import type { StudyDocument } from "../study-spec/layers";
import { sceneHash } from "./images";
type Scenes = StudyDocument["plan"]["image_style"]["scenes"];
export async function coverage(pool: Store, s: StyleScope, scenes: Scenes) {
  const planned = scenes.filter((scene) => typeof scene !== "string");
  if (!planned.length) return {};
  return styleTransaction(pool, s, async (db) => {
    const inventory = await photoInventory(db, s);
    const sent = new Set(await dispatchedPhotos(db, s));
    return Object.fromEntries(
      planned.map((scene) => {
        const hash = sceneHash(scene);
        const rows = inventory.filter((r) => r.scene === scene.key && r.hash === hash);
        const asset = rows.find((r) => r.kind === "photo")?.key;
        const failed =
          !asset &&
          (rows.some((r) => r.kind === "candidate" && r.reason !== "pending") ||
            sent.has(JSON.stringify([scene.key, hash])) ||
            sent.has(scene.key));
        return [scene.key, { asset, failed }];
      }),
    );
  });
}
