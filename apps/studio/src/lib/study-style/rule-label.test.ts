import assert from "node:assert/strict";
import test from "node:test";
import {localizedRule} from "./rule-label";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";

test("only unchanged product rules are translated, never organization edits",()=>{
  const rule={layer:"noisia",id:"sources",text:en.StudyStyle.default_sources};
  assert.equal(localizedRule(rule,es.StudyStyle),es.StudyStyle.default_sources);
  assert.equal(localizedRule({...rule,layer:"marca"},es.StudyStyle),rule.text);
  assert.equal(localizedRule({...rule,text:"Our sources"},es.StudyStyle),"Our sources");
});
