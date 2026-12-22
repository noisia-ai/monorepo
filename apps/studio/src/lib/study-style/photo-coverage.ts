import { styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import { photoInventory, dispatchedPhotos } from "@noisia/db/study-book/style-assets";
import type { StudyDocument } from "../study-spec/layers";
import { sceneHash } from "./images";
type Scenes = StudyDocument["plan"]["image_style"]["scenes"];
export async function coverage(pool: Store, s: StyleScope, scenes: Scenes) {
  const planned = scenes.filter((scene) => typeof scene !== "string");
  if (!planned.length) return {};
  return styleTransaction(pool, s, async (db) => {
    const versions = planned.map((spec) => ({ spec, hash: sceneHash(spec) }));
    const inventory = await photoInventory(db, s, versions);
    const sent = new Set(await dispatchedPhotos(db, s, versions));
    return Object.fromEntries(
      versions.map(({ spec: scene, hash }) => {
        const rows = inventory.filter((r) => r.scene === scene.key && r.hash === hash);
        const asset = rows.find((r) => r.kind === "photo")?.key;
        const failed =
          !asset &&
          (rows.some((r) => r.kind === "candidate" && r.reason !== "pending") ||
            sent.has(scene.key));
        return [scene.key, { asset, failed }];
      }),
    );
  });
}
