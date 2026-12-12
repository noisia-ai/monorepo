import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, fixtures, simulatedModel } from "./evaluation";

test("144 catalog scenarios, scripted plans and isolated packets for two blind judges", async () => {
  const simulation = simulatedModel();
  const [a, b] = await evaluate(input => {
    assert.deepEqual(Object.keys(input), ["id", "prompt"]);
    return simulation(input);
  });
  assert.equal(a.length, 144);
  assert.deepEqual(a, b);
  assert.notEqual(a[0], b[0]);
  assert.equal(new Set(fixtures().map(s => s.tool)).size, 48);
  const trace = (id: string) => a.find(s => s.id === id)!.calls;
  assert.deepEqual(trace("06.2"), ["marca.crear"]);
  assert.deepEqual(trace("13.1"), ["costo.cotizar_paso", "web.investigar", "web.guardar_fuente", "marca.proponer_valores"]);
  for (const id of ["01.3", "03.3", "04.3", "08.3", "13.3", "15.3", "19.2", "27.3", "48.3"]) assert.deepEqual(trace(id), []);
  await assert.rejects(evaluate(async () => ({ calls: ["inventada"], answer: "" })), /Unknown tool/u);
});
