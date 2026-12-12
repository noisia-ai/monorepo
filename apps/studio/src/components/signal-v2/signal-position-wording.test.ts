import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signalConsumerMessageKeyV1, signalIndicatorsOfPositionV1, SIGNAL_POSITION_WORDING_ON } from "./signal-position-wording";

const named = ["title", "trigger", "barrier", "triggerExamples", "barrierExamples"] as const;

test("a brand of position is named by its own words, as the product decided, and a brand of consumers keeps its own", () => {
  assert.equal(SIGNAL_POSITION_WORDING_ON, true);
  for (const key of named) {
    assert.equal(signalConsumerMessageKeyV1(key, true), `consumers.position.${key}`);
    assert.equal(signalConsumerMessageKeyV1(key, false), `consumers.${key}`);
  }
  // Turned off, every brand reads the words of a brand of consumers.
  for (const key of named) for (const ofPosition of [true, false]) assert.equal(signalConsumerMessageKeyV1(key, ofPosition, false), `consumers.${key}`);
  const es = JSON.parse(readFileSync(new URL("../../../messages/es-MX.json", import.meta.url), "utf8")).SignalV2.workspaceTopics.consumers.position;
  const en = JSON.parse(readFileSync(new URL("../../../messages/en-US.json", import.meta.url), "utf8")).SignalV2.workspaceTopics.consumers.position;
  assert.deepEqual([es.trigger, es.barrier, en.trigger, en.barrier], ["A favor", "En contra", "In favor", "Against"]);
});

test("turned on, only a brand of position is named by its own words, and both languages have them", () => {
  for (const key of named) {
    assert.equal(signalConsumerMessageKeyV1(key, true, true), `consumers.position.${key}`);
    assert.equal(signalConsumerMessageKeyV1(key, false, true), `consumers.${key}`);
  }
  assert.deepEqual([signalIndicatorsOfPositionV1({ mixed: 0 }), signalIndicatorsOfPositionV1({}), signalIndicatorsOfPositionV1(null)], [true, false, false]);
  for (const locale of ["es-MX", "en-US"]) {
    const consumers = JSON.parse(readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")).SignalV2.workspaceTopics.consumers;
    assert.deepEqual(Object.keys(consumers.position).sort(), [...named].sort(), locale);
    for (const key of named) assert.notEqual(consumers.position[key], consumers[key], `${locale}: ${key} says something else`);
    assert.equal(typeof consumers.mixed, "string");
  }
});
