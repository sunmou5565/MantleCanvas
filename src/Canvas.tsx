import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  useReactFlow,
  useUpdateNodeInternals,
  applyNodeChanges,
  applyEdgeChanges,
  type NodeProps,
  type XYPosition,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Image,
  Film,
  Music,
  FileText,
  SlidersHorizontal,
  Square,
  Plus,
  Play,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  Maximize,
  Minus,
  Link2Off,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  LoaderCircle,
  Sparkles,
  ArrowRight,
  FolderOpen,
  Download,
  Bookmark,
  Check,
  X,
  MousePointer2,
  Scan,
  PanelLeft,
  LayoutDashboard,
  Pencil,
  Search,
  type LucideIcon,
} from "lucide-react";
import {
  Studio,
  api,
  keys,
  kinds,
  url,
  Options,
  Preview,
  PromptEnhance,
} from "./shared";
import {
  get,
  block,
  ports,
  inputs,
  connect,
  connectionError,
  order,
  parameters,
  config,
  addInput,
  ensureResult,
  free,
  remove,
  output,
  switchKind,
  migrate,
  starter,
  update,
  type Data,
  type Block,
  type Graph,
  type Port,
  type CanvasEntry,
} from "./flow";
import type { AssetKind, Item, Kind } from "../types";
import {
  cloneCanvas,
  removeCanvas,
  renameCanvas,
  restoreCanvases,
} from "./canvas-store";

type Add = AssetKind | "config" | "note";
type Menu = {
  at: XYPosition;
  left: number;
  top: number;
  node?: string;
  link?: string;
  from?: string;
};
type Editor = {
  graph: Graph;
  running: string;
  failed?: string;
  edit: (fn: (g: Graph) => Graph, group?: string) => void;
  execute: (id: string) => void;
  show: (e: MouseEvent, id: string) => void;
  upload: (files: File[], position: XYPosition, target?: string) => void;
  focus: (id: string) => void;
};
const BoardContext = createContext<Editor>(null!);
const entries: [Add, string, LucideIcon][] = [
  ["image", "图片节点", Image],
  ["video", "视频节点", Film],
  ["audio", "音频节点", Music],
  ["text", "文本节点", FileText],
  ["config", "生成配置", SlidersHorizontal],
  ["note", "注释", Square],
];
const storage = "mantle.flow";
const collectionKey = "mantle.canvases.v1";
const migrationMarker = "mantle.canvases.migrated";
export function migrateCanvases(
  current: Graph,
  entries: CanvasEntry[] | null,
  now = Date.now(),
): CanvasEntry[] {
  if (entries?.length) return entries;
  const legacy = localStorage.getItem(storage);
  const graph = legacy ? loadGraph(legacy) : current;
  return [
    { id: crypto.randomUUID(), name: "未命名画布", updatedAt: now, graph },
  ];
}
function loadGraph(raw: string): Graph {
  const g = JSON.parse(raw);
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges))
    throw Error("画布数据格式不正确");
  if (g.nodes.some((n: Block) => String(n.type) === "block")) {
    const next = migrate(g);
    if (!localStorage.getItem(storage + ".v1"))
      localStorage.setItem(storage + ".v1", raw);
    return next;
  }
  if (g.nodes.some((n: Block) => n.type !== "studio" || !n.data?.role))
    throw Error("画布版本不兼容");
  return g;
}
function readCanvases(): CanvasEntry[] | null {
  try {
    const raw = localStorage.getItem(collectionKey);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return Array.isArray(value) &&
      value.every(
        (v) =>
          v &&
          typeof v.id === "string" &&
          typeof v.name === "string" &&
          Array.isArray(v.graph?.nodes) &&
          Array.isArray(v.graph?.edges),
      )
      ? value
      : null;
  } catch {
    return null;
  }
}
function saveCanvases(
  entries: CanvasEntry[],
  current: string,
  graph: Graph,
  viewport?: Viewport,
) {
  const next = entries.map((entry) =>
    entry.id === current
      ? { ...entry, graph, viewport, updatedAt: Date.now() }
      : entry,
  );
  localStorage.setItem(collectionKey, JSON.stringify(next));
  localStorage.setItem(
    storage,
    JSON.stringify({
      version: 2,
      nodes: graph.nodes.map(({ id, type, position, data }) => ({
        id,
        type,
        position,
        data,
      })),
      edges: graph.edges.map(({ id, source, target, targetHandle }) => ({
        id,
        source,
        target,
        targetHandle,
      })),
    }),
  );
  return next;
}
function PortRow({ id, p }: { id: string; p: Port }) {
  const { graph, edit, focus, running } = useContext(BoardContext);
  const { items } = useContext(Studio);
  const links = graph.edges.filter(
    (e) => e.target === id && e.targetHandle === p,
  );
  const many = p === "refs" || p === "prompt";
  return (
    <div className="mc-port" data-kind={ports[p][1]}>
      <Handle
        type="target"
        position={Position.Left}
        id={p}
        title={"连接" + ports[p][0]}
      />
      <span>{ports[p][0]}</span>
      <div className="mc-pills nowheel nodrag">
        {links.map((e, index) => {
          const d = get(graph, e.source)?.data;
          if (!d || d.role === "note" || d.role === "config") return null;
          const i = items.find((i) => i.id === d.item);
          const label =
            d.text || i?.name || (d.role === "result" ? "待生成" : "待填入");
          return (
            <div className="mc-pill" key={e.id}>
              <button title={"定位：" + label} onClick={() => focus(e.source)}>
                {i?.kind === "image" && i.ext && <img src={url(i)} alt="" />}
                <span>
                  {many ? `${index + 1} · ` : ""}
                  {label}
                </span>
              </button>
              <button
                disabled={!!running}
                title="断开连接"
                onClick={() => edit((g) => remove(g, [], [e.id]))}
              >
                <X />
              </button>
            </div>
          );
        })}
      </div>
      {(!links.length || many) && (
        <button
          className="mc-plus nodrag"
          disabled={!!running || (p === "refs" && links.length >= 8)}
          title={"添加" + ports[p][0] + "输入节点"}
          onClick={() => edit((g) => addInput(g, id, p))}
        >
          <Plus />
        </button>
      )}
    </div>
  );
}
function Generator({
  id,
  v,
}: {
  id: string;
  v: Extract<Data, { role: "config" }>;
}) {
  const { graph, running, edit, execute } = useContext(BoardContext);
  const { notify } = useContext(Studio);
  const setKind = (k: Kind) => {
    if (k === v.kind) return;
    const old = output(graph, id);
    if (old && graph.edges.some((e) => e.source === old)) {
      const d = get(graph, old)?.data;
      if (d?.role === "result" && !d.item) {
        notify("请先断开空结果的下游连接，再切换类型");
        return;
      }
    }
    edit((g) => switchKind(g, id, k));
  };
  const count = graph.edges.filter((e) => e.target === id).length;
  return (
    <>
      <div className="mc-tabs nodrag">
        {keys.map((k) => {
          const [label, Icon] = kinds[k];
          return (
            <button
              key={k}
              disabled={!!running}
              aria-pressed={v.kind === k}
              onClick={() => setKind(k)}
            >
              <Icon />
              {label}
            </button>
          );
        })}
      </div>
      <div className="mc-ports">
        {inputs(v.kind).map((p) => (
          <PortRow id={id} p={p} key={p} />
        ))}
      </div>
      <fieldset disabled={!!running} className="nodrag mc-settings">
        <div className="mc-prompt-editor">
          <div className="mc-prompt-editor">
            <textarea
              rows={4}
              className="nowheel"
              aria-label="生成提示词"
              placeholder="描述你的想法，或连接文本节点…"
              value={v.prompt}
              onChange={(e) =>
                edit(
                  (g) => update(g, id, { ...v, prompt: e.target.value }),
                  id + "-prompt",
                )
              }
            />
            <PromptEnhance
              value={v.prompt}
              kind={v.kind}
              compact
              onChange={(prompt) =>
                edit((g) => update(g, id, { ...v, prompt }), id + "-prompt")
              }
            />
          </div>
        </div>
        <Options
          v={{ ...v, refs: [] }}
          set={(change) => edit((g) => update(g, id, { ...v, ...change }))}
        />
        <div className="row between mc-foot">
          <small>已连接 {count} 项</small>
          <button
            className="mc-run"
            onClick={() => execute(id)}
            title="仅生成此节点，直接使用上游现有结果"
          >
            {running === id ? (
              <>
                <LoaderCircle className="spin" />
                生成中
              </>
            ) : (
              <>
                <Sparkles />
                生成
              </>
            )}
          </button>
        </div>
      </fieldset>
      <Handle
        type="source"
        position={Position.Right}
        data-kind={v.kind}
        title="拖出连线，自动插入独立结果"
      />
    </>
  );
}
function Asset({
  id,
  d,
}: {
  id: string;
  d: Extract<Data, { role: "source" | "result" }>;
}) {
  const { items, pick, open, save, saveText, notify } = useContext(Studio);
  const { graph, edit, running, execute } = useContext(BoardContext);
  const parent = graph.edges.find(
    (e) => e.target === id && e.targetHandle === "result",
  )?.source;
  const loading = parent && running === parent;
  const item = items.find((i) => i.id === d.item),
    versions = d.versions ?? [],
    index = versions.indexOf(d.item ?? "");
  const [label, Icon] = kinds[d.kind];
  const choose = () =>
    pick(
      (i) =>
        edit((g) =>
          update(g, id, {
            role: "source",
            kind: i.kind,
            item: i.id,
            text: i.text,
          }),
        ),
      d.kind,
    );
  const step = (delta: number) =>
    edit((g) => update(g, id, { ...d, item: versions[index + delta] }));
  return (
    <>
      {parent && (
        <Handle
          type="target"
          isConnectable={false}
          id="result"
          position={Position.Left}
          data-kind={d.kind}
        />
      )}
      <div className="mc-media nowheel nodrag">
        {loading ? (
          <div className="mc-empty">
            <LoaderCircle className="spin" />
            正在生成{label}…
          </div>
        ) : !parent && d.kind === "text" ? (
          <div className="mc-text-editor">
            <textarea
              disabled={!!running}
              value={d.text ?? item?.text ?? ""}
              placeholder="在此输入文本，例如画面描述、风格或分镜…"
              aria-label="文本节点"
              rows={7}
              onChange={(e) =>
                edit(
                  (g) =>
                    update(g, id, {
                      ...d,
                      text: e.target.value,
                      item: undefined,
                    }),
                  id + "-text",
                )
              }
            />
            <div className="mc-text-tools row between nodrag">
              <PromptEnhance
                value={d.text ?? item?.text ?? ""}
                kind="text"
                compact
                onChange={(text) =>
                  edit(
                    (g) => update(g, id, { ...d, text, item: undefined }),
                    id + "-text",
                  )
                }
              />
              <button
                disabled={!!running || !(d.text ?? item?.text)?.trim()}
                onClick={async () => {
                  try {
                    const saved = await saveText(d.text ?? item?.text ?? "");
                    edit((g) =>
                      update(g, id, {
                        ...d,
                        role: "source",
                        kind: "text",
                        item: saved.id,
                        text: saved.text,
                      }),
                    );
                    notify("文本已保存到素材库");
                  } catch (error) {
                    notify((error as Error).message);
                  }
                }}
              >
                <Bookmark />
                保存到素材库
              </button>
            </div>
          </div>
        ) : item ? (
          <Preview i={item} small />
        ) : parent ? (
          <button
            disabled={!!running}
            className="mc-empty"
            onClick={() => execute(parent)}
          >
            <Icon />
            点击生成{label}结果
          </button>
        ) : (
          <button disabled={!!running} className="mc-empty" onClick={choose}>
            <Icon />
            选择{label}
            <small>从素材库选择或拖入文件</small>
          </button>
        )}
      </div>
      <div className="mc-foot nodrag row">
        {parent ? (
          versions.length > 1 ? (
            <div className="row mc-versions">
              <button
                disabled={!!running || index <= 0}
                onClick={() => step(-1)}
                title="上一版"
              >
                <ChevronLeft />
              </button>
              {index + 1} / {versions.length}
              <button
                disabled={!!running || index === versions.length - 1}
                onClick={() => step(1)}
                title="下一版"
              >
                <ChevronRight />
              </button>
            </div>
          ) : (
            <small>{item?.source || "等待生成"}</small>
          )
        ) : (
          <button disabled={!!running} onClick={choose}>
            <FolderOpen />
            {item ? "替换素材" : "素材库"}
          </button>
        )}
        {item?.status === "error" && parent && (
          <button disabled={!!running} onClick={() => execute(parent)}>
            重新生成
          </button>
        )}
        {item?.status === "done" && (
          <>
            <button title="预览详情" onClick={() => open(item)}>
              <Scan />
            </button>
            <button
              onClick={() => save(item)}
              title={item.saved ? "移出素材库" : "加入素材库"}
            >
              {item.saved ? <Check /> : <Bookmark />}
              {item.saved ? "已入库" : "入库"}
            </button>
            <a
              title="下载"
              href={url(item)}
              download={item.id + (item.ext || ".txt")}
            >
              <Download />
            </a>
          </>
        )}
      </div>
      <Handle
        type="source"
        data-kind={d.kind}
        position={Position.Right}
        title={"输出" + label}
      />
    </>
  );
}
function Card({
  data,
  id,
  positionAbsoluteX: x,
  positionAbsoluteY: y,
}: NodeProps<Block>) {
  const { graph, edit, show, upload, running, failed } =
    useContext(BoardContext);
  // React Flow mirrors nodes in an effect. Rendering its previous value here
  // would overwrite the browser's current edit and interrupt IME composition.
  const d = get(graph, id)?.data ?? data;
  const internals = useUpdateNodeInternals();
  const kind = d.role === "note" ? "note" : d.kind;
  useEffect(() => internals(id), [internals, id, kind, d.role]);
  const Icon =
    d.role === "config"
      ? SlidersHorizontal
      : d.role === "note"
        ? Square
        : kinds[d.kind][1];
  const title =
    d.role === "config"
      ? "生成配置"
      : d.role === "note"
        ? "注释"
        : (d.kind === "text" ? "文本" : kinds[d.kind][0]) +
          (d.role === "source" ? "节点" : "结果");
  return (
    <section
      className={
        "mc-card mc-" +
        d.role +
        (running === id ? " mc-busy" : "") +
        (failed === id ? " mc-failed" : "")
      }
      onDrop={(e) => {
        if (d.role !== "source") return;
        e.preventDefault();
        e.stopPropagation();
        upload([...e.dataTransfer.files].slice(0, 1), { x, y }, id);
      }}
    >
      <div className="mc-title row">
        <Icon />
        <strong>{title}</strong>
        <button
          className="nodrag"
          title="节点操作"
          disabled={!!running}
          onClick={(e) => show(e, id)}
        >
          <Ellipsis />
        </button>
      </div>
      {d.role === "config" ? (
        <Generator v={d} id={id} />
      ) : d.role === "note" ? (
        <textarea
          className="nodrag nowheel"
          rows={6}
          disabled={!!running}
          value={d.text}
          placeholder="记录思路或修改意见…"
          onChange={(e) =>
            edit(
              (g) => update(g, id, { role: "note", text: e.target.value }),
              id + "-note",
            )
          }
        />
      ) : (
        <Asset id={id} d={d} />
      )}
    </section>
  );
}
const nodeTypes = { studio: Card };
function Board({ active }: { active: boolean }) {
  const ctx = useContext(Studio),
    { notify, run, refresh } = ctx;
  const rf = useReactFlow<Block>();
  const [initial] = useState(() => {
    try {
      const entries = readCanvases();
      if (entries?.length) {
        if (!localStorage.getItem(migrationMarker)) {
          localStorage.setItem(migrationMarker, "1");
          if (
            entries.length === 1 &&
            entries[0].name === "未命名画布" &&
            entries[0].graph.nodes.length === 0
          ) {
            const previous = localStorage.getItem(storage);
            const graph = previous ? loadGraph(previous) : starter();
            const migrated = [{ ...entries[0], graph, updatedAt: Date.now() }];
            localStorage.setItem(collectionKey, JSON.stringify(migrated));
            return migrated;
          }
        }
        return entries;
      }
      const legacy = localStorage.getItem(storage);
      const graph = legacy ? loadGraph(legacy) : starter();
      const migrated = restoreCanvases(null, graph, crypto.randomUUID());
      localStorage.setItem(collectionKey, JSON.stringify(migrated));
      localStorage.setItem(migrationMarker, "1");
      return migrated;
    } catch {
      return null;
    }
  });
  const [collection, setCollection] = useState<CanvasEntry[] | null>(initial);
  const [currentId, setCurrentId] = useState(initial?.[0]?.id ?? "");
  const currentEntry =
    collection?.find((entry) => entry.id === currentId) ?? collection?.[0];
  const [graph, render] = useState<Graph>(
    currentEntry?.graph ?? { nodes: [], edges: [] },
  );
  const current = useRef(graph),
    past = useRef<Graph[]>([]),
    future = useRef<Graph[]>([]),
    group = useRef("");
  const [running, setRunning] = useState(""),
    [failed, fail] = useState(""),
    [menu, show] = useState<Menu>(),
    [zoom, magnify] = useState(1);
  const [railOpen, setRailOpen] = useState(true);
  const [canvasQuery, setCanvasQuery] = useState("");
  const [canvasMenu, setCanvasMenu] = useState<{
    id: string;
    left: number;
    top: number;
  }>();
  const board = useRef<HTMLDivElement>(null),
    viewport = useRef<Viewport | null>(null),
    locked = useRef(false);
  const write = (g: Graph) => {
    current.current = g;
    render(g);
    if (collection) {
      try {
        const next = saveCanvases(
          collection,
          currentEntry?.id ?? currentId,
          g,
          viewport.current ?? currentEntry?.viewport,
        );
        setCollection(next);
      } catch {
        notify("本地空间不足，画布未保存");
      }
    }
  };
  function snapshot() {
    if (!collection) return [] as CanvasEntry[];
    const next = saveCanvases(
      collection,
      currentEntry?.id ?? currentId,
      current.current,
      viewport.current ?? currentEntry?.viewport,
    );
    setCollection(next);
    return next;
  }
  function switchCanvas(id: string) {
    if (locked.current) return;
    setCanvasMenu(undefined);
    const currentCollection = snapshot();
    const target = currentCollection.find((entry) => entry.id === id);
    if (!target) return;
    show(undefined);
    past.current = [];
    future.current = [];
    group.current = "";
    current.current = target.graph;
    render(target.graph);
    viewport.current = target.viewport ?? null;
    setCurrentId(target.id);
    requestAnimationFrame(() => {
      if (target.viewport) rf.setViewport(target.viewport);
      else rf.fitView({ padding: 0.12, maxZoom: 1.05 });
    });
  }
  function createCanvas() {
    if (locked.current) return;
    setCanvasMenu(undefined);
    const entry: CanvasEntry = {
      id: crypto.randomUUID(),
      name: "未命名画布",
      updatedAt: Date.now(),
      graph: { nodes: [], edges: [] },
    };
    const next = [entry, ...snapshot()];
    setCollection(next);
    current.current = entry.graph;
    render(entry.graph);
    viewport.current = null;
    past.current = [];
    future.current = [];
    setCurrentId(entry.id);
    requestAnimationFrame(() => rf.fitView({ padding: 0.12, maxZoom: 1.05 }));
    try {
      localStorage.setItem(collectionKey, JSON.stringify(next));
    } catch {
      notify("本地空间不足，画布未保存");
    }
  }
  function renameActiveCanvas(entry: CanvasEntry) {
    const name = prompt("画布名称", entry.name)?.trim();
    if (!name) return;
    const next = renameCanvas(collection ?? [], entry.id, name);
    setCollection(next);
    localStorage.setItem(collectionKey, JSON.stringify(next));
  }
  function duplicateCanvas(entry: CanvasEntry) {
    const copy = cloneCanvas(entry, crypto.randomUUID());
    const next = [copy, ...snapshot()];
    setCollection(next);
    current.current = copy.graph;
    render(copy.graph);
    viewport.current = copy.viewport ?? null;
    setCurrentId(copy.id);
    localStorage.setItem(collectionKey, JSON.stringify(next));
    requestAnimationFrame(() => {
      if (copy.viewport) rf.setViewport(copy.viewport);
      else rf.fitView({ padding: 0.12, maxZoom: 1.05 });
    });
  }
  function deleteCanvas(entry: CanvasEntry) {
    if (collection?.length === 1) {
      notify("至少保留一个画布");
      return;
    }
    if (!confirm(`删除画布「${entry.name}」？`)) return;
    const all = snapshot();
    const next = removeCanvas(all, entry.id);
    setCollection(next);
    localStorage.setItem(collectionKey, JSON.stringify(next));
    if (currentId === entry.id) {
      const target = next[0];
      current.current = target.graph;
      render(target.graph);
      viewport.current = target.viewport ?? null;
      setCurrentId(target.id);
      past.current = [];
      future.current = [];
    }
  }
  function remember() {
    past.current = [...past.current.slice(-39), current.current];
    future.current = [];
    group.current = "";
  }
  const edit: Editor["edit"] = (fn, key = "") => {
    if (locked.current) return;
    try {
      const next = fn(current.current);
      if (next === current.current) return;
      if (!key || group.current !== key) remember();
      group.current = key;
      write(next);
      fail("");
    } catch (e) {
      notify((e as Error).message);
    }
  };
  function undo(redo = false) {
    if (locked.current) return;
    const [from, to] = redo
      ? [future.current, past.current]
      : [past.current, future.current];
    const g = from.pop();
    if (!g) return;
    to.push(current.current);
    group.current = "";
    write(g);
    show(undefined);
    fail("");
  }
  useEffect(() => {
    if (!initial || graph.nodes.some((n) => n.dragging)) return;
    try {
      const next = saveCanvases(
        collection ?? initial,
        currentEntry?.id ?? currentId,
        graph,
        viewport.current ?? currentEntry?.viewport,
      );
      setCollection(next);
    } catch {
      notify("本地空间不足，画布未保存");
    }
  }, [graph]);
  const focus = (id: string) => {
    const n = get(current.current, id);
    if (n)
      rf.fitView({ nodes: [n], duration: 270, maxZoom: 1.1, padding: 0.2 });
  };
  function openMenu(client: XYPosition, info: Partial<Menu> = {}) {
    if (locked.current || !board.current) return;
    const rect = board.current.getBoundingClientRect();
    show({
      left: Math.max(6, Math.min(client.x - rect.left, rect.width - 219)),
      top: Math.max(
        5,
        Math.min(
          client.y - rect.top,
          rect.height - (info.link ? 66 : info.node || info.from ? 232 : 277),
        ),
      ),
      at: rf.screenToFlowPosition(client),
      ...info,
    });
  }
  function context(
    e: MouseEvent | globalThis.MouseEvent,
    info: Partial<Menu> = {},
  ) {
    if ((e.target as Element).closest("textarea,input,select")) return;
    e.preventDefault();
    e.stopPropagation();
    openMenu({ x: e.clientX, y: e.clientY }, info);
  }
  function canvasContext(e: MouseEvent | globalThis.MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();
    if (locked.current || !board.current) return;
    const rect = board.current.getBoundingClientRect();
    show(undefined);
    setCanvasMenu({
      id,
      left: Math.max(8, Math.min(e.clientX - rect.left, rect.width - 184)),
      top: Math.max(8, Math.min(e.clientY - rect.top, rect.height - 174)),
    });
  }
  function duplicate(id: string) {
    edit((g) => {
      const n = get(g, id)!,
        d = n.data;
      const copy = block(
        d.role === "result"
          ? { role: "source", kind: d.kind, item: d.item }
          : d,
        free(g, { x: n.position.x + 30, y: n.position.y + 50 }),
      );
      return { ...g, nodes: [...g.nodes, copy] };
    });
  }
  function erase() {
    edit((g) =>
      remove(
        g,
        g.nodes.filter((n) => n.selected).map((n) => n.id),
        g.edges.filter((e) => e.selected).map((e) => e.id),
      ),
    );
  }
  useEffect(() => {
    if (!active) {
      show(undefined);
      setCanvasMenu(undefined);
      return;
    }
    function close(e: PointerEvent) {
      if (!(e.target as Element).closest(".mc-menu")) show(undefined);
      if (!(e.target as Element).closest(".canvas-menu")) {
        setCanvasMenu(undefined);
      }
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        show(undefined);
        setCanvasMenu(undefined);
      }
      if (
        e.isComposing ||
        locked.current ||
        document.querySelector('[role="dialog"]') ||
        (e.target as Element).closest("input,select,textarea,[contenteditable]")
      )
        return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === "z" || k === "y") {
          e.preventDefault();
          undo(e.shiftKey || k === "y");
        }
        if (k === "d") {
          const n = current.current.nodes.find((n) => n.selected);
          if (n) {
            e.preventDefault();
            duplicate(n.id);
          }
        }
      } else if (k === "delete" || k === "backspace") {
        e.preventDefault();
        erase();
        show(undefined);
      }
    }
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", key);
    };
  }, [active]);
  async function upload(files: File[], at: XYPosition, target?: string) {
    if (!files.length || locked.current) return;
    let count = 0;
    try {
      for (const file of files) {
        const d = target ? get(current.current, target)?.data : null;
        if (d?.role === "source" && file.type.split("/")[0] !== d.kind)
          throw Error("请拖入" + kinds[d.kind][0] + "文件");
        const data = new FormData();
        data.append("file", file);
        const i = await api("upload", data);
        const asset: Data = {
          role: "source",
          kind: i.kind,
          item: i.id,
          text: i.text,
        };
        edit((g) =>
          target
            ? update(g, target, asset)
            : {
                ...g,
                nodes: [
                  ...g.nodes,
                  block(asset, { x: at.x + count * 373, y: at.y }),
                ],
              },
        );
        count++;
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      if (count) await refresh();
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    upload(
      [...e.dataTransfer.files],
      rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
    );
  }
  async function execute(only?: string) {
    if (locked.current) return;
    locked.current = true;
    show(undefined);
    fail("");
    let id = "";
    try {
      let draft = current.current;
      const plan = order(draft, only),
        fresh = new Map<string, Item>();
      if (!plan.length) throw Error("请先添加生成配置");
      for (id of plan) {
        draft = ensureResult(draft, id);
        const v = parameters(draft, id, ctx, fresh);
        fresh.set(output(draft, id)!, {
          kind: v.kind,
          text: "预检",
          id: "pending",
          source: "",
          saved: false,
          status: "done",
          time: 0,
          name: "",
        });
      }
      fresh.clear();
      remember();
      write(draft);
      for (id of plan) {
        setRunning(id);
        const v = parameters(draft, id, ctx, fresh),
          rid = output(draft, id)!;
        const item = await run(v);
        const d = get(current.current, rid)?.data;
        if (d?.role === "result") {
          const versions = [
            ...(d.versions ?? (d.item ? [d.item] : [])),
            item.id,
          ];
          write(
            update(current.current, rid, { ...d, item: item.id, versions }),
          );
        }
        if (item.status !== "done") throw Error(item.error || "生成失败");
        fresh.set(rid, item);
      }
      notify(only ? "生成完成" : "流程运行完成");
    } catch (e) {
      fail(id);
      notify((e as Error).message);
    } finally {
      locked.current = false;
      setRunning("");
    }
  }
  if (!active) return null;
  if (!initial)
    return (
      <div className="empty">
        画布加载失败，已保留原始数据。请检查浏览器本地存储。
      </div>
    );
  const selected = menu?.node ? get(graph, menu.node) : undefined,
    from = menu?.from ? get(graph, menu.from) : undefined;
  const add = (k: Add) => {
    const d: Data =
      k === "config"
        ? config()
        : k === "note"
          ? { role: "note", text: "" }
          : { role: "source", kind: k };
    const n = block(d, menu!.at);
    edit((g) => ({
      ...g,
      nodes: [
        ...g.nodes.map((n) => ({ ...n, selected: false })),
        { ...n, selected: true },
      ],
    }));
  };
  function downstream(n: Block, p: Port, kind: Kind) {
    edit((g) => {
      const graph = ensureResult(g, n.id),
        source = get(graph, output(graph, n.id) ?? n.id)!;
      const target = block(
        config(kind),
        free(
          graph,
          menu?.from && n.data.role !== "config"
            ? menu.at
            : { x: source.position.x + 425, y: source.position.y },
        ),
      );
      return connect(
        { ...graph, nodes: [...graph.nodes, target] },
        source.id,
        target.id,
        p,
      );
    });
  }
  const next = from ?? selected;
  const nextOptions = (n: Block) => {
    const d = n.data;
    if (d.role === "note" || (d.role === "config" && !from)) return null;
    const options: [string, Port, Kind][] =
      d.kind === "image"
        ? [
            ["用作参考图", "refs", "image"],
            ["用作视频首帧", "first", "video"],
            ["用作视频尾帧", "last", "video"],
          ]
        : d.kind === "text"
          ? [
              ["连接图片生成", "prompt", "image"],
              ["连接视频生成", "prompt", "video"],
              ["连接文字生成", "prompt", "text"],
            ]
          : [
              [
                "连接视频生成",
                d.kind === "audio" ? "audioRef" : "videoRef",
                "video",
              ],
            ];
    return options.map(([title, p, k]) => (
      <button key={title} onClick={() => downstream(n, p, k)}>
        <ArrowRight />
        {title}
      </button>
    ));
  };
  return (
    <BoardContext.Provider
      value={{
        graph,
        edit,
        execute,
        upload,
        running,
        failed,
        focus,
        show: (e, id) => context(e, { node: id }),
      }}
    >
      <div
        className={
          "board " + (railOpen ? "board-has-rail" : "board-rail-collapsed")
        }
        ref={board}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={drop}
      >
        <aside
          className={"canvas-rail " + (railOpen ? "open" : "closed")}
          aria-label="画布列表"
        >
          <div className="canvas-rail-top">
            <button
              className="canvas-toggle"
              title={railOpen ? "收起画布列表" : "展开画布列表"}
              aria-label={railOpen ? "收起画布列表" : "展开画布列表"}
              onClick={() => setRailOpen(!railOpen)}
            >
              <PanelLeft />
            </button>
            {railOpen && (
              <>
                <strong>我的画布</strong>
                <button
                  className="canvas-new"
                  title="新建画布"
                  aria-label="新建画布"
                  onClick={createCanvas}
                >
                  <Plus />
                </button>
              </>
            )}
          </div>
          {railOpen && (
            <>
              <label className="canvas-search">
                <Search />
                <input
                  aria-label="搜索画布"
                  placeholder="搜索画布..."
                  value={canvasQuery}
                  onChange={(e) => setCanvasQuery(e.target.value)}
                />
              </label>
              <div className="canvas-list">
                {(collection ?? [])
                  .filter((entry) =>
                    entry.name
                      .toLowerCase()
                      .includes(canvasQuery.toLowerCase()),
                  )
                  .map((entry) => (
                    <article
                      key={entry.id}
                      className={
                        "canvas-entry " +
                        (entry.id === currentEntry?.id ? "selected" : "")
                      }
                      onContextMenu={(e) => canvasContext(e, entry.id)}
                    >
                      <button
                        className="canvas-entry-main"
                        title="右键管理画布"
                        aria-haspopup="menu"
                        aria-current={
                          entry.id === currentEntry?.id ? "page" : undefined
                        }
                        onClick={() => switchCanvas(entry.id)}
                      >
                        <span className="canvas-entry-icon">
                          <LayoutDashboard />
                        </span>
                        <span className="canvas-entry-text">
                          <strong>{entry.name}</strong>
                          <small>
                            {entry.graph.nodes.length} 个节点 ·{" "}
                            {new Date(entry.updatedAt).toLocaleDateString(
                              "zh-CN",
                              { month: "numeric", day: "numeric" },
                            )}
                          </small>
                        </span>
                      </button>
                    </article>
                  ))}
                {(collection ?? []).length === 0 && (
                  <p>还没有画布，点击上方 + 新建。</p>
                )}
              </div>
              <button className="canvas-add" onClick={createCanvas}>
                <Plus />
                新建画布
              </button>
            </>
          )}
        </aside>
        {canvasMenu &&
          (() => {
            const entry = collection?.find((item) => item.id === canvasMenu.id);
            if (!entry) return null;
            return (
              <div
                className="canvas-menu"
                role="menu"
                aria-label={`${entry.name} 操作`}
                style={{ left: canvasMenu.left, top: canvasMenu.top }}
                onContextMenu={(e) => e.preventDefault()}
              >
                <div className="canvas-menu-title" title={entry.name}>
                  {entry.name}
                </div>
                <button
                  role="menuitem"
                  onClick={() => {
                    setCanvasMenu(undefined);
                    renameActiveCanvas(entry);
                  }}
                >
                  <Pencil />
                  重命名
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setCanvasMenu(undefined);
                    duplicateCanvas(entry);
                  }}
                >
                  <Copy />
                  复制画布
                </button>
                <button
                  role="menuitem"
                  className="error"
                  onClick={() => {
                    setCanvasMenu(undefined);
                    deleteCanvas(entry);
                  }}
                >
                  <Trash2 />
                  删除画布
                </button>
              </div>
            );
          })()}
        <ReactFlow<Block>
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={nodeTypes}
          colorMode="dark"
          minZoom={0.14}
          maxZoom={2.2}
          fitView={!viewport.current}
          defaultViewport={viewport.current ?? undefined}
          fitViewOptions={{ padding: 0.12, maxZoom: 1.05 }}
          onMoveStart={() => show(undefined)}
          onMoveEnd={(_, v) => {
            viewport.current = v;
            magnify(v.zoom);
            try {
              const next = saveCanvases(
                collection ?? [],
                currentEntry?.id ?? currentId,
                current.current,
                v,
              );
              setCollection(next);
            } catch {
              notify("画布视口未能保存");
            }
          }}
          onInit={(instance) => magnify(instance.getZoom())}
          onMove={(_, v) => magnify(v.zoom)}
          nodesConnectable={!running}
          nodesDraggable={!running}
          deleteKeyCode={null}
          panOnDrag={[0, 1]}
          selectNodesOnDrag={false}
          connectionRadius={24}
          onNodeDragStart={() => remember()}
          onNodesChange={(changes) =>
            write({
              ...current.current,
              nodes: applyNodeChanges(changes, current.current.nodes),
            })
          }
          onEdgesChange={(changes) =>
            write({
              ...current.current,
              edges: applyEdgeChanges(changes, current.current.edges),
            })
          }
          onPaneContextMenu={(e) => context(e)}
          onNodeContextMenu={(e, n) => context(e, { node: n.id })}
          onEdgeContextMenu={(e, l) => context(e, { link: l.id })}
          isValidConnection={(c) =>
            !connectionError(
              current.current,
              c.source,
              c.target,
              c.targetHandle,
            )
          }
          onConnect={(c) =>
            edit((g) => connect(g, c.source, c.target, c.targetHandle as Port))
          }
          onConnectEnd={(e, s) => {
            if (
              s.isValid ||
              !s.fromNode ||
              !(e.target as Element).classList.contains("react-flow__pane")
            )
              return;
            const point = "changedTouches" in e ? e.changedTouches[0] : e,
              client = { x: point.clientX, y: point.clientY },
              id = s.fromNode.id;
            if (s.fromHandle?.type === "target" && s.fromHandle.id) {
              const at = rf.screenToFlowPosition(client);
              edit((g) =>
                addInput(g, id, s.fromHandle!.id as Port, {
                  x: at.x - 324,
                  y: at.y - 100,
                }),
              );
            } else openMenu(client, { from: id });
          }}
        >
          <Background
            variant={BackgroundVariant.Lines}
            gap={36}
            color="#26262a"
            lineWidth={0.8}
          />
        </ReactFlow>
        <div className="mc-tools mc-left row">
          <button
            disabled={!!running}
            onClick={(e) => {
              const r = board.current!.getBoundingClientRect();
              openMenu(
                {
                  x: e.currentTarget.getBoundingClientRect().left,
                  y: r.top + 69,
                },
                {
                  at: rf.screenToFlowPosition({
                    x: r.left + r.width / 2 - 140,
                    y: r.top + r.height / 2 - 104,
                  }),
                },
              );
            }}
          >
            <Plus />
            添加节点
          </button>
          <i />
          <button
            title="撤销 Ctrl+Z"
            disabled={!!running || !past.current.length}
            onClick={() => undo()}
          >
            <Undo2 />
          </button>
          <button
            title="重做 Ctrl+Shift+Z"
            disabled={!!running || !future.current.length}
            onClick={() => undo(true)}
          >
            <Redo2 />
          </button>
        </div>
        <button
          className="mc-all mc-run"
          disabled={!!running}
          onClick={() => execute()}
        >
          {running ? <LoaderCircle className="spin" /> : <Play />}
          {running ? "运行中…" : "运行全部"}
        </button>
        <div className="mc-tools mc-zoom row">
          <button title="缩小" onClick={() => rf.zoomOut()}>
            <Minus />
          </button>
          <button title="恢复 100%" onClick={() => rf.zoomTo(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button title="放大" onClick={() => rf.zoomIn()}>
            <Plus />
          </button>
          <i />
          <button
            title="适应画布"
            onClick={() =>
              rf.fitView({ padding: 0.12, duration: 250, maxZoom: 1.1 })
            }
          >
            <Maximize />
          </button>
        </div>
        <div className="mc-help row">
          <MousePointer2 />
          右键添加节点 · 拖入素材 · 拖动圆点连线 · Delete 移除
        </div>
        {menu && (
          <div
            className="mc-menu"
            role="menu"
            style={{ left: menu.left, top: menu.top }}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => show(undefined)}
          >
            {menu.link ? (
              <button onClick={() => edit((g) => remove(g, [], [menu.link!]))}>
                <Link2Off />
                断开连接
              </button>
            ) : next ? (
              <>
                {nextOptions(next)}
                {selected && (
                  <>
                    {selected.data.role === "config" && (
                      <button onClick={() => execute(selected.id)}>
                        <Sparkles />
                        生成此节点
                      </button>
                    )}
                    <button onClick={() => duplicate(selected.id)}>
                      <Copy />
                      {selected.data.role === "result"
                        ? "复制为独立素材"
                        : "复制节点"}
                    </button>
                    <button
                      className="error"
                      onClick={() => edit((g) => remove(g, [selected.id]))}
                    >
                      <Trash2 />
                      删除节点
                    </button>
                  </>
                )}
              </>
            ) : (
              entries.map(([k, name, Icon]) => (
                <button key={k} role="menuitem" onClick={() => add(k)}>
                  <Icon />
                  在此添加{name}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </BoardContext.Provider>
  );
}
export default function Canvas({ active }: { active: boolean }) {
  return (
    <ReactFlowProvider>
      <Board active={active} />
    </ReactFlowProvider>
  );
}
