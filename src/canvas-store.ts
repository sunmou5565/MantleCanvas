import type { CanvasEntry, Graph } from "./flow";
export function restoreCanvases(
  entries: CanvasEntry[] | null,
  legacy: Graph,
  id: string,
  now = Date.now(),
): CanvasEntry[] {
  if (entries?.length) return entries;
  return [{ id, name: "未命名画布", updatedAt: now, graph: legacy }];
}
export function cloneCanvas(
  source: CanvasEntry,
  id: string,
  now = Date.now(),
): CanvasEntry {
  const nodes = source.graph.nodes.map((node) => ({
    ...node,
    id: crypto.randomUUID(),
    selected: false,
    dragging: false,
  }));
  const map = new Map(
    source.graph.nodes.map((node, index) => [node.id, nodes[index].id]),
  );
  return {
    ...source,
    id,
    name: (source.name + " 副本").slice(0, 64),
    updatedAt: now,
    graph: {
      nodes,
      edges: source.graph.edges.map((edge) => ({
        ...edge,
        id: crypto.randomUUID(),
        source: map.get(edge.source)!,
        target: map.get(edge.target)!,
      })),
    },
    viewport: source.viewport ? { ...source.viewport } : undefined,
  };
}
export function renameCanvas(
  entries: CanvasEntry[],
  id: string,
  name: string,
  now = Date.now(),
): CanvasEntry[] {
  return entries.map((entry) =>
    entry.id === id
      ? { ...entry, name: name.trim().slice(0, 64), updatedAt: now }
      : entry,
  );
}
export function removeCanvas(
  entries: CanvasEntry[],
  id: string,
): CanvasEntry[] {
  return entries.length <= 1
    ? entries
    : entries.filter((entry) => entry.id !== id);
}
