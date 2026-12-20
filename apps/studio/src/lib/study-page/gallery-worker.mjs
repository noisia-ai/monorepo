// Run React DOM in Node, outside the App Router's react-server module graph.
// Only the two bundled examples can cross this boundary.
import { parentPort, workerData } from "node:worker_threads";
import { require as load } from "tsx/cjs/api";
const { renderStudyDocument } = load("./document.ts",import.meta.url);
const page = workerData.library
  ? load("./samples.ts",import.meta.url).libraryPage
  : load("../study-spec/fixtures.ts",import.meta.url).syntheticResolvedPage;
parentPort.postMessage(renderStudyDocument({ ...page, language: workerData.language }, { mode: workerData.mode }));
