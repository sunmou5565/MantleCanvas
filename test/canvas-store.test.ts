import test from "node:test";
import assert from "node:assert/strict";
import {
  cloneCanvas,
  removeCanvas,
  renameCanvas,
  restoreCanvases,
} from "../src/canvas-store";
import { starter, type CanvasEntry } from "../src/flow";

const entry: CanvasEntry = {
  id: "one",
  name: "故事板",
  updatedAt: 10,
  graph: starter(),
  viewport: { x: 12, y: -8, zoom: 0.8 },
};
test("旧单画布迁移只包一层，保留节点、连线与视口兼容值", () => {
  const restored = restoreCanvases(
    [entry],
    { nodes: [], edges: [] },
    "ignored",
    99,
  );
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, "one");
  const migrated = restoreCanvases(null, entry.graph, "moved", 99);
  assert.equal(migrated[0].name, "未命名画布");
  assert.equal(migrated[0].updatedAt, 99);
  assert.deepEqual(migrated[0].graph, entry.graph);
});
test("画布副本重新映射节点与连接，独立保留类型和视口", () => {
  const copy = cloneCanvas(entry, "two", 42);
  assert.notEqual(copy.name, entry.name);
  assert.equal(copy.updatedAt, 42);
  assert.deepEqual(copy.viewport, entry.viewport);
  assert.equal(copy.graph.nodes.length, entry.graph.nodes.length);
  assert(
    copy.graph.nodes.every(
      (n) => !entry.graph.nodes.some((old) => old.id === n.id),
    ),
  );
  for (const edge of copy.graph.edges) {
    assert(copy.graph.nodes.some((n) => n.id === edge.source));
    assert(copy.graph.nodes.some((n) => n.id === edge.target));
    assert.notEqual(
      edge.id,
      entry.graph.edges.find((old) => old.id === edge.id)?.id,
    );
  }
});
test("重命名只改目标项，删除最后一张时保留可用画布", () => {
  const other = { ...entry, id: "two", name: "宣传片" };
  const renamed = renameCanvas([entry, other], "two", "  商品图  ", 123);
  assert.equal(renamed[0].name, "故事板");
  assert.equal(renamed[1].name, "商品图");
  assert.equal(renamed[1].updatedAt, 123);
  assert.equal(removeCanvas([entry], "one")[0].id, "one");
  assert.deepEqual(
    removeCanvas([entry, other], "one").map((x) => x.id),
    ["two"],
  );
});
