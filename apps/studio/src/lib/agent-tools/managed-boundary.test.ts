import test from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { managedTransport } from "./managed-transport";
import { mountSurvey } from "./sandbox";

test("only an explicit allow on the async stream dispatches a custom tool", async () => {
  const calls = [undefined, "deny", "ask", "allow"].map((evaluated_permission, index) => ({
    type: "agent.custom_tool_use",
    id: "event-" + index,
    name: "estudio__publicar",
    input: { revision: 7 },
    evaluated_permission,
  }));
  const events = {
    async *list() {
      yield* calls.slice(0, 2);
    },
    async *stream() {
      yield* calls.slice(2);
    },
  };
  const api = managedTransport({ beta: { sessions: { events } } } as unknown as Anthropic, {
    agent: "test",
    environment_id: "test",
    async_tools: { type: "enabled" },
  });
  const received = [];
  for await (const event of api.events("session")) received.push(event);
  assert.deepEqual(received, [
    { kind: "tool", id: "event-2", name: "custom", native: true, input: {} },
    { kind: "tool", id: "event-3", name: "estudio__publicar", input: { revision: 7 }, thread: undefined },
  ]);
});

test("uncertain network permissions stop creation before attaching brand files", async () => {
  let attached = false;
  for (const settings of [
    {},
    { allow_mcp_servers: false },
    { allow_package_managers: false },
    { allow_mcp_servers: false, allow_package_managers: true },
    { allow_mcp_servers: true, allow_package_managers: false },
  ]) {
    const networking = { type: "limited", allowed_hosts: [], ...settings };
    const client = {
      beta: {
        environments: { retrieve: async () => ({ config: { type: "cloud", networking } }) },
        sessions: { create: async () => ({ id: "unexpected" }) },
      },
    };
    const api = managedTransport(
      client as unknown as Anthropic,
      { agent: "test", environment_id: "test" },
      async () => {
        attached = true;
        return [];
      },
    );
    await assert.rejects(api.create(), /environment_not_isolated/);
  }
  assert.equal(attached, false);
});

test("the validated score header is the one Python receives, including spreadsheet exports with BOM", async () => {
  const files = {
    async upload({ file }: { file: File }) {
      // TextDecoder normally discards a byte order mark. Python's csv reader does not.
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from("score\r\n8\r\n"));
      return { id: "file" };
    },
  };
  const mounted = await mountSurvey({ beta: { files } } as unknown as Anthropic, "\uFEFFscore\r\n8\r\n");
  assert.equal(mounted.mount_path, "/survey.csv");
});

test("even a writing request from a nested session cannot spend", async () => {
  const events = {
    async *list() {
      yield {type:"agent.custom_tool_use",name:"estudio__componer",input:{accion:"escribir"},
        id:"event",session_thread_id:"nested",evaluated_permission:"allow"};
    },
    async *stream() {},
  };
  const api=managedTransport({beta:{sessions:{events}}} as unknown as Anthropic,
    {agent:"study", environment_id:"sandbox"});
  await assert.rejects(async()=>{for await (const event of api.events("s"))assert.fail(event.id);},/delegate_forbidden/);
});
