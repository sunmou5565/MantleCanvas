import type { Edge, Node, XYPosition, Viewport } from "@xyflow/react";
import type { AssetKind, Item, Kind, Params, State } from "../types";
import { resolutionOf } from "./catalog";

export const ports = {
  prompt: ["文本", "text"],
  refs: ["参考图", "image"],
  first: ["首帧", "image"],
  last: ["尾帧", "image"],
  videoRef: ["参考视频", "video"],
  audioRef: ["参考音频", "audio"],
} as const;
export type Port = keyof typeof ports;
export const inputs = (k: Kind): Port[] =>
  k === "video"
    ? ["prompt", "first", "last", "refs", "videoRef", "audioRef"]
    : ["prompt", "refs"];
export type Settings = Pick<
  Params,
  | "kind"
  | "model"
  | "ratio"
  | "duration"
  | "prompt"
  | "art"
  | "resolution"
  | "parallel"
>;
export type Data =
  | ({ role: "config" } & Settings)
  | {
      role: "source" | "result";
      kind: AssetKind;
      item?: string;
      text?: string;
      versions?: string[];
    }
  | { role: "note"; text: string };
export type Block = Node<Data, "studio">;
export type Graph = { nodes: Block[]; edges: Edge[] };
export type CanvasEntry = {
  id: string;
  name: string;
  updatedAt: number;
  graph: Graph;
  viewport?: Viewport;
};
export const uid = () => crypto.randomUUID();
export const config = (
  kind: Kind = "image",
  prompt = "",
): Settings & { role: "config" } => ({
  role: "config",
  kind,
  prompt,
  model: "demo",
  duration: 5,
  ratio: "16:9",
  resolution: resolutionOf(kind),
  parallel: 1,
});
export const block = (
  data: Data,
  position: XYPosition,
  id: string = uid(),
): Block => ({ type: "studio", data, position, id });
const wire = (source: string, target: string, targetHandle: string): Edge => ({
  source,
  target,
  targetHandle,
  id: uid(),
});
export const output = (g: Graph, id: string) =>
  g.edges.find((e) => e.source === id && e.targetHandle === "result")?.target;
export const get = (g: Graph, id: string) => g.nodes.find((n) => n.id === id);
export const update = (g: Graph, id: string, data: Data): Graph => ({
  ...g,
  nodes: g.nodes.map((n) => (n.id === id ? { ...n, data } : n)),
});
export function free(g: Graph, point: XYPosition) {
  let { x, y } = point;
  for (const n of [...g.nodes].sort((a, b) => a.position.y - b.position.y)) {
    const bottom =
      n.position.y +
      (n.measured?.height ?? (n.data.role === "config" ? 440 : 295)) +
      32;
    if (
      Math.abs(x - n.position.x) < 363 &&
      y < bottom &&
      y + 305 > n.position.y
    )
      y = bottom;
  }
  return { x, y };
}
// An output remains usable as an independent asset when its producer is removed.
export function remove(g: Graph, ids: string[], links: string[] = []): Graph {
  const edges = g.edges.filter(
    (e) =>
      !ids.includes(e.source) &&
      !ids.includes(e.target) &&
      !links.includes(e.id),
  );
  const nodes = g.nodes
    .filter((n) => !ids.includes(n.id))
    .map((n) =>
      n.data.role === "result" &&
      !edges.some((e) => e.target === n.id && e.targetHandle === "result")
        ? {
            ...n,
            data: {
              role: "source" as const,
              kind: n.data.kind,
              item: n.data.item,
            },
          }
        : n,
    );
  return { nodes, edges };
}
export function ensureResult(g: Graph, producer: string, item?: string): Graph {
  const n = get(g, producer);
  if (!n || n.data.role !== "config" || output(g, producer)) return g;
  const r = block(
    { role: "result", kind: n.data.kind, item },
    free(g, { x: n.position.x + 443, y: n.position.y + 30 }),
  );
  return {
    nodes: [...g.nodes, r],
    edges: [...g.edges, wire(producer, r.id, "result")],
  };
}
export function connectionError(
  g: Graph,
  source: string,
  target: string,
  p: string | null | undefined,
) {
  const a = get(g, source)?.data,
    b = get(g, target)?.data;
  if (
    !a ||
    a.role === "note" ||
    b?.role !== "config" ||
    !p ||
    !inputs(b.kind).includes(p as Port) ||
    a.kind !== ports[p as Port][1]
  )
    return "请连接相同类型的端口";
  const from = a.role === "config" ? (output(g, source) ?? source) : source;
  const links = g.edges.filter(
    (e) => e.target === target && e.targetHandle === p,
  );
  if (links.some((e) => e.source === from)) return "已经连接";
  if (p === "refs" && links.length >= 8) return "最多 8 张参考图";
  const todo = [target],
    seen = new Set<string>();
  while (todo.length) {
    const id = todo.pop()!;
    if (id === from || id === source) return "不能形成循环";
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of g.edges) if (e.source === id) todo.push(e.target);
  }
}
export function connect(
  g: Graph,
  source: string,
  target: string,
  p: Port,
): Graph {
  const message = connectionError(g, source, target, p);
  if (message) throw Error(message);
  g = ensureResult(g, source);
  const edges = g.edges.filter(
    (e) =>
      p === "refs" ||
      p === "prompt" ||
      e.target !== target ||
      e.targetHandle !== p,
  );
  return {
    ...g,
    edges: [...edges, wire(output(g, source) ?? source, target, p)],
  };
}
export function switchKind(g: Graph, id: string, kind: Kind) {
  const old = get(g, id)?.data;
  if (old?.role !== "config" || old.kind === kind) return g;
  const incompatible = g.edges.filter(
    (e) =>
      e.source === id ||
      (e.target === id && !inputs(kind).includes(e.targetHandle as Port)),
  );
  const previous = get(g, output(g, id) ?? "");
  const discard =
    previous?.data.role === "result" &&
    !previous.data.item &&
    !g.edges.some((e) => e.source === previous.id);
  return update(
    remove(
      g,
      discard ? [previous!.id] : [],
      incompatible.map((e) => e.id),
    ),
    id,
    { ...old, kind, model: "demo" },
  );
}
export function addInput(
  g: Graph,
  target: string,
  p: Port,
  position?: XYPosition,
) {
  const { x, y } = get(g, target)!.position;
  const node = block(
    { role: "source", kind: ports[p][1] },
    position ?? free(g, { x: x - 411, y }),
  );
  return connect({ ...g, nodes: [...g.nodes, node] }, node.id, target, p);
}
export function migrate(old: {
  nodes: Node<Params & { output?: string }>[];
  edges: Edge[];
}): Graph {
  let g: Graph = {
    nodes: old.nodes.map(({ id, position, data: d }) =>
      block(
        {
          ...config(d.kind, d.prompt),
          model: d.model,
          ratio: d.ratio,
          duration: d.duration,
          art: d.art,
        },
        { x: position.x * 2.25, y: position.y * 1.35 },
        id,
      ),
    ),
    edges: [],
  };
  for (const n of old.nodes)
    if (n.data.output || old.edges.some((e) => e.source === n.id))
      g = ensureResult(g, n.id, n.data.output);
  for (const e of old.edges)
    g.edges.push({ ...e, source: output(g, e.source)!, sourceHandle: null });
  for (const { id, data } of old.nodes) {
    const { x, y } = get(g, id)!.position;
    const add = (p: Port, item?: string) => {
      if (!item) return;
      const node = block(
        { role: "source", kind: "image", item },
        free(g, { x: x - 420, y }),
      );
      g.nodes.push(node);
      if (
        p === "refs" ||
        !g.edges.some((e) => e.target === id && e.targetHandle === p)
      )
        g.edges.push(wire(node.id, id, p));
    };
    add("first", data.first);
    add("last", data.last);
    data.refs?.forEach((i) => add("refs", i));
  }
  return g;
}
export function starter(): Graph {
  const nodes = [
    block(
      {
        role: "source",
        kind: "text",
        text: "落日时分的山间湖泊，松林映在平静的水面上。",
      },
      { x: 0, y: 62 },
      "brief",
    ),
    block(
      config("image", "电影胶片，柔和的侧逆光，广角远景。"),
      { x: 398, y: 0 },
      "still",
    ),
    block(
      config("video", "镜头缓缓推进，湖面泛起涟漪。"),
      { x: 1270, y: -65 },
      "motion",
    ),
  ];
  return connect(
    connect({ nodes, edges: [] }, "brief", "still", "prompt"),
    "still",
    "motion",
    "first",
  );
}
// A single run reads the visible outputs; full runs resolve every producer once.
export function order(g: Graph, only?: string) {
  const plan: string[] = [],
    visiting = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id)) throw Error("请先断开循环连线");
    if (plan.includes(id)) return;
    visiting.add(id);
    if (!only)
      for (const e of g.edges.filter((e) => e.target === id)) {
        const producer = g.edges.find(
          (l) => l.target === e.source && l.targetHandle === "result",
        );
        if (producer) visit(producer.source);
      }
    visiting.delete(id);
    plan.push(id);
  }
  for (const n of g.nodes)
    if (n.data.role === "config" && (!only || n.id === only)) visit(n.id);
  return plan;
}
export function parameters(
  g: Graph,
  id: string,
  db: Pick<State, "items" | "models">,
  fresh: Map<string, Item>,
): Params {
  const data = get(g, id)?.data;
  if (data?.role !== "config") throw Error("未找到生成配置");
  const { role, ...settings } = data;
  const v: Params = { ...settings, refs: [] },
    texts: string[] = [];
  if (
    v.model !== "demo" &&
    !db.models.some((m) => m.kind === v.kind && m.id === v.model)
  )
    throw Error("请重新选择可用模型");
  for (const e of g.edges.filter((e) => e.target === id)) {
    const p = e.targetHandle as Port,
      d = get(g, e.source)?.data;
    if (
      !d ||
      d.role === "note" ||
      d.role === "config" ||
      !inputs(v.kind).includes(p) ||
      ports[p][1] !== d.kind
    )
      throw Error("连线类型不匹配");
    const item =
      fresh.get(e.source) ??
      db.items.find(
        (i) => i.id === d.item && i.kind === d.kind && i.status === "done",
      );
    if (p === "prompt" && d.role === "source" && d.text !== undefined) {
      if (!d.text.trim()) throw Error("请填写已连接的文本节点");
      texts.push(d.text.trim());
      continue;
    }
    if (!item)
      throw Error(
        d.role === "result"
          ? "请先生成上游结果，或点击运行全部"
          : `请先补充${ports[p][0]}，或断开该连线`,
      );
    if (p === "prompt") texts.push(item.text ?? "");
    else if (p === "refs") v.refs.push(item.id);
    else v[p] = item.id;
  }
  if (v.refs.length > 8) throw Error("最多 8 张参考图");
  v.prompt = [...texts, v.prompt].filter(Boolean).join("\n").trim();
  if (!v.prompt || v.prompt.length > 32000)
    throw Error("请输入 1 至 32000 字提示词或连接文本");
  return v;
}
