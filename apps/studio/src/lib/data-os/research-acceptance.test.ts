import assert from "node:assert/strict";
import test from "node:test";

import { acceptResearchedList, emptyResearchAcceptance, sameBrandName, withdrawResearchAcceptance } from "./research-acceptance";

test("what was accepted from the research of one brand does not travel to another", () => {
  // The same brand with other capitals, accents or spacing is not another brand.
  assert.equal(sameBrandName("  Café  Ejemplo ", "cafe ejemplo"), true);
  assert.equal(sameBrandName("Casa Ejemplo", "Casa Ejemplo Uno"), false);

  // Only what the research added is remembered as its own.
  const accepted = emptyResearchAcceptance(" Marca Uno ");
  assert.equal(accepted.brand, "Marca Uno");
  const aliases = acceptResearchedList(["la uno", "@marcauno"], ["la uno", "marca 1", "MarcaUno"]);
  assert.deepEqual(aliases.values, ["la uno", "@marcauno", "marca 1", "MarcaUno"]);
  assert.deepEqual(aliases.added, ["marca 1", "MarcaUno"]);
  assert.equal(acceptResearchedList(Array.from({ length: 79 }, (_, index) => `a${index}`), ["x", "y"]).values.length, 80);

  const fields = {
    aliases: aliases.values, competitors: ["Rival typed by hand", "Rival Suggested"],
    description: "A description the research wrote.", notes: "Notes the person rewrote afterwards."
  };
  const cleaned = withdrawResearchAcceptance(fields, {
    ...accepted, aliases: aliases.added, competitors: ["Rival Suggested"],
    description: "A description the research wrote.", notes: "Notes the research wrote."
  });
  // What the person typed stays; an accepted text they rewrote is theirs and stays too.
  assert.deepEqual(cleaned, {
    aliases: ["la uno", "@marcauno"], competitors: ["Rival typed by hand"], description: "", notes: "Notes the person rewrote afterwards.", withdrawn: 4
  });
  // Nothing accepted, nothing withdrawn.
  assert.deepEqual(withdrawResearchAcceptance(fields, accepted), { ...fields, withdrawn: 0 });
});
