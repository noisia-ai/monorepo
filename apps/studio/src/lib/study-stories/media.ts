import { safeAsset, evidenceBySuffix } from "../study-page/blocks";
import type { ResolvedPage, ResolvedScene, ResolvedSlide } from "../study-spec/resolved";

export type StoryMedia = {
  cover?: string;
  capture?: string;
  logo?: string;
  networks?: { name: string; value: number; text: string }[];
};

function photograph(slide: ResolvedSlide) {
  const hero = slide.blocks.find(b => b.component === "cover" || b.component === "chapter_divider");
  return safeAsset(slide.image) ?? safeAsset(Object.entries(hero?.assets ?? {}).find(([k]) => !k.startsWith("logo"))?.[1]);
}

// Only use published counts from a single network breakdown. The order and
// labels in the scene are editorial choices, never estimates of share.
// Undefined means the total must stand alone. Null flags a contradictory
// selection against a fully published table (for editorial validation only).
export function networkData(page: ResolvedPage, scene: Extract<ResolvedScene,{type:"base"}>) {
  const normalize = (s:string) => s.trim().toLowerCase();
  const other = (s: string) => ["otros", "other", "others"].includes(normalize(s));
  if (!scene.networks.length || scene.networks.some(other)) return;
  let mismatch = false;
  for (const slide of page.slides) for (const block of slide.blocks) {
    const tables = Object.values(block.tables);
    if (block.chart) tables.push(block.chart.table);
    for (const table of tables) {
      const dim = table.columns.find(c => c.role==="dimension" && ["red","network","platform"].includes(c.name));
      const measure = table.columns.find(c => c.role==="measure" && c.name==="mentions");
      if (!dim || !measure || table.base!==scene.note) continue;
      if (!table.rows.length || table.rows.some(row => {
        const count = row[measure.name];
        const source = row[dim.name];
        return !count || !("value" in count) || count.value === null || count.value < 5 ||
          !source || !("k" in source) || other(source.k) || other(source.l);
      })) continue;
      mismatch = true;
      if (new Set(scene.networks.map(normalize)).size !== scene.networks.length) continue;
      const bars = scene.networks.flatMap(name => {
        const matches=table.rows.filter(row=>{
          const cell=row[dim.name];
          return cell && "k" in cell && normalize(cell.l)===normalize(name);
        });
        const cell=matches.length===1 && matches[0]![measure.name];
        return cell && "value" in cell && cell.value!==null && cell.value>=5 ?
          [{name,value:cell.value,text:cell.text}] : [];
      });
      if (bars.length===scene.networks.length && bars.reduce((sum,row)=>sum+row.value,0)<=(scene.value.value ?? 0)) return bars;
    }
  }
  return mismatch ? null : undefined;
}

export function sealedStoryMedia(media: StoryMedia): StoryMedia {
  return {
    cover: safeAsset(media.cover, true),
    capture: safeAsset(media.capture, true),
    logo: media.logo === "noisia" || media.logo === "ninguno" ? media.logo : safeAsset(media.logo, true),
    networks: media.networks,
  };
}

// Shared by the editorial gates, the live reader and the sealed preview.
// Send only the media used by this scene, never a slide or a drill token.
export function sceneMedia(page: ResolvedPage, scene: ResolvedScene): StoryMedia {
  const slide = page.slides.find(s => s.id===scene.from_slide);
  if (!slide) return {};
  if (scene.type==="base") return {networks:networkData(page,scene) ?? undefined};
  if (scene.type==="closing") return {logo:page.theme.logo==="noisia"?"noisia":safeAsset(page.theme.logo) ?? "ninguno"};
  if (scene.type==="post") {
    for (const block of slide.blocks) {
      if (block.component!=="quote_capture" && block.component!=="in_real_life") continue;
      for (const {photos,quotes} of evidenceBySuffix(block).values()) {
        const at=quotes.findIndex(q=>q.network===scene.platform && q.text.trim()===scene.text.trim());
        if (at>=0 && photos[at]) return {capture:safeAsset(photos[at])};
      }
    }
  }
  if (page.theme.image.no_photos || !["cover","hook","tension","stat","empty","bet","takeaway"].includes(scene.type)) return {};
  // Campaign pictures share the suffix of the recommendation and its figure.
  if (scene.type==="bet") {
    for (const block of slide.blocks) {
      if (block.component!=="recommendations") continue;
      const keys=Object.keys(block.values).filter(key=>{
        const entry=block.values[key]!;
        return entry.value===scene.value.value && entry.text===scene.value.text;
      });
      const suffix=keys.length===1 && keys[0]!.match(/_(\d+)$/)?.[1];
      const photo=suffix && safeAsset(block.assets["image_"+suffix]);
      if (photo) return {cover:photo};
    }
  }
  const chapter=slide.chapter && page.slides.find(s=>s.chapter===slide.chapter && s.blocks.some(b=>b.component==="chapter_divider"));
  const cover=photograph(slide) ?? (chapter ? photograph(chapter) : undefined);
  return {cover};
}
