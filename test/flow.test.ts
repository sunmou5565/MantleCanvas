import test from "node:test";
import assert from "node:assert/strict";
import {
  block,
  config,
  connect,
  connectionError,
  get,
  order,
  parameters,
  output,
  migrate,
  remove,
  starter,
  switchKind,
  type Graph,
} from "../src/flow";
import type { Item, Params } from "../types";
const item = (id: string, kind: Item["kind"] = "image"): Item => ({
  id,
  kind,
  name: id,
  status: "done",
  time: 1,
  source: "test",
  saved: true,
});
test("旧画布的参考图、首尾帧与结果可在新画布继续使用", () => {
  const data: Params = {
    kind: "video",
    refs: ["ref"],
    first: "first",
    last: "last",
    duration: 5,
    model: "demo",
    ratio: "16:9",
    prompt: "航拍",
  };
  const g = migrate({
    nodes: [
      { id: "v", data: { ...data, output: "clip" }, position: { x: 10, y: 0 } },
    ],
    edges: [],
  });
  assert.equal(g.nodes.length, 5);
  const d = get(g, output(g, "v")!)!.data;
  assert(d.role === "result");
  assert.equal(d.item, "clip");
  const params = parameters(
    g,
    "v",
    { items: ["ref", "first", "last"].map((id) => item(id)), models: [] },
    new Map(),
  );
  assert.deepEqual(
    JSON.parse(
      JSON.stringify({ ...params, resolution: undefined, parallel: undefined }),
    ),
    data,
  );
});
test("单步使用已有结果，全量运行按依赖去重；禁止环路与错误连线", () => {
  const g = starter(),
    id = output(g, "still")!;
  assert.deepEqual(order(g, "motion"), ["motion"]);
  assert.throws(
    () => parameters(g, "motion", { items: [], models: [] }, new Map()),
    /上游/,
  );
  const fork = connect(g, id, "motion", "refs");
  assert.deepEqual(order({ ...fork, nodes: [...fork.nodes].reverse() }), [
    "still",
    "motion",
  ]);
  const v = parameters(
    fork,
    "motion",
    { items: [], models: [] },
    new Map([[id, item("new")]]),
  );
  assert.equal(v.first, "new");
  assert.deepEqual(v.refs, ["new"]);
  assert.ok(connectionError(g, "brief", "motion", "first"));
  assert.ok(connectionError(g, id, "still", "refs"));
  assert.equal(get(remove(g, ["still"]), id)?.data.role, "source");
});
test("多参考图有序，独占端口替换，切换模型类型移除不兼容的连线", () => {
  const nodes = [
    block(config("video", "test"), { x: 0, y: 0 }, "v"),
    ...["a", "b", "video", "audio"].map((id) =>
      block(
        {
          role: "source",
          kind: id === "video" || id === "audio" ? id : "image",
          item: id,
        },
        { x: 0, y: 0 },
        id,
      ),
    ),
  ];
  let g: Graph = { nodes, edges: [] };
  for (const id of ["a", "b"]) {
    g = connect(g, id, "v", "refs");
    g = connect(g, id, "v", "first");
  }
  g = connect(connect(g, "video", "v", "videoRef"), "audio", "v", "audioRef");
  const v = parameters(
    g,
    "v",
    {
      models: [],
      items: [
        item("a"),
        item("b"),
        item("video", "video"),
        item("audio", "audio"),
      ],
    },
    new Map(),
  );
  assert.deepEqual(v.refs, ["a", "b"]);
  assert.equal(v.first, "b");
  assert.equal(v.videoRef, "video");
  assert.equal(v.audioRef, "audio");
  assert.equal(switchKind(g, "v", "image").edges.length, 2);
});
