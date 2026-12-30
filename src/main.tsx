import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Bot,
  ChevronRight,
  FolderOpen,
  Image as Photo,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  PanelRight,
  Plus,
  Settings2,
  Sparkles,
  Video,
  Workflow,
  X,
  Film,
  Play,
  FileText,
  Search,
  CheckCircle2,
  type LucideIcon,
} from "lucide-react";
import {
  Actions,
  api,
  Gallery,
  kinds,
  Modal,
  ModelChoice,
  Options,
  Preview,
  PromptEnhance,
  Studio,
  url,
  type Context,
} from "./shared";
import type { AssetKind, Item, Kind, Params, State } from "../types";
import {
  displayPrompt,
  draft,
  intent,
  messages,
  sections,
  turn,
  type Draft,
  type Mode,
} from "./agent";
import { resolutionOf } from "./catalog";
import Canvas from "./Canvas";
import Models from "./Models";
import "./style.css";
import "./canvas.css";
import "./studio.css";

const pages = [
  ["创作", Sparkles],
  ["画布", Workflow],
  ["素材库", FolderOpen],
  ["设置", Settings2],
] as const;
const modes: [Mode, string, LucideIcon][] = [
  ["agent", "Agent", Bot],
  ["image", "图片", Photo],
  ["video", "视频", Video],
];
const intro: Record<Mode, [string, string]> = {
  agent: [
    "今天想创作什么？",
    "和我聊聊，或直接说「画一张日落海报」「把它变成视频」",
  ],
  image: ["想画一幅什么样的图？", "描述主体、环境和画风，也可以添加参考图。"],
  video: ["让画面动起来", "描述动作与镜头，或从一张首帧开始。"],
};
const placeholder = {
  agent: "发消息，或描述想生成的图片、视频…",
  image: "描述想生成的画面…",
  video: "描述主体动作、镜头运动与氛围…",
};
const stamp = (time: number) =>
  new Date(time).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
type Select = (i: Item) => void;

function Shelf({
  title,
  Icon,
  count,
  children,
  initial = true,
}: {
  title: string;
  Icon: LucideIcon;
  count: number;
  children: ReactNode;
  initial?: boolean;
}) {
  const [open, toggle] = useState(initial);
  return (
    <section className="shelf">
      <button
        className="shelf-title"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Icon />
        {title}
        <b>{count}</b>
        <ChevronRight />
      </button>
      {open && (
        <div className="shelf-content">
          {count ? children : <small>暂无{title}</small>}
        </div>
      )}
    </section>
  );
}
function Drawer({
  items,
  thread,
  close,
  open,
  resume,
  board,
}: {
  items: Item[];
  thread: string;
  close: () => void;
  open: Select;
  resume: (id: string) => void;
  board: () => void;
}) {
  const [query, search] = useState("");
  const groups = sections(items),
    match = (v: string) => v.toLowerCase().includes(query.trim().toLowerCase());
  const threads = groups.threads.filter((t) => match(t.title));
  const [nodes, setNodes] = useState(0);
  useEffect(() => {
    try {
      setNodes(
        JSON.parse(localStorage.getItem("mantle.flow") || "{}").nodes?.length ??
          0,
      );
    } catch {
      setNodes(0);
    }
  }, [items]);
  return (
    <>
      <div className="drawer-shade" onClick={close} />
      <section
        id="library-drawer"
        className="studio-drawer"
        aria-label="创作抽屉"
      >
        <div className="drawer-head row between">
          <h2>我的创作</h2>
          <button title="收起侧栏" aria-label="收起侧栏" onClick={close}>
            <PanelRight />
          </button>
        </div>
        <label className="drawer-search">
          <Search />
          <input
            placeholder="搜索对话和作品"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button aria-label="清空搜索" onClick={() => search("")}>
              <X />
            </button>
          )}
        </label>
        <div className="drawer-scroll">
          <Shelf title="对话" Icon={MessageCircle} count={threads.length}>
            {threads.map((t) => (
              <button
                className={
                  "drawer-line " + (thread === t.id ? "is-current" : "")
                }
                key={t.id}
                onClick={() => resume(t.id)}
                title={t.title}
              >
                <span>{t.title}</span>
                <time>{stamp(t.time)}</time>
              </button>
            ))}
          </Shelf>
          {(["image", "video", "text"] as const).map((k) => {
            const group = groups[k].filter((i) => match(displayPrompt(i)));
            if (k === "text" && !group.length) return null;
            return (
              <Shelf
                key={k}
                Icon={k === "image" ? Photo : k === "video" ? Film : FileText}
                title={k === "text" ? "文字作品" : kinds[k][0]}
                count={group.length}
                initial={k !== "text"}
              >
                {group.map((i) => (
                  <button
                    key={i.id}
                    className="drawer-line drawer-work"
                    title={displayPrompt(i)}
                    onClick={() => open(i)}
                  >
                    <span className="work-cover">
                      {i.status === "running" ? (
                        <LoaderCircle className="spin" />
                      ) : i.status === "error" ? (
                        <X />
                      ) : k === "image" ? (
                        <img loading="lazy" alt="" src={url(i)} />
                      ) : k === "video" ? (
                        <>
                          <video
                            muted
                            playsInline
                            preload="metadata"
                            src={url(i) + "#t=0.1"}
                          />
                          <Play />
                        </>
                      ) : (
                        <FileText />
                      )}
                    </span>
                    <div>
                      <span>{displayPrompt(i)}</span>
                      <time>
                        {i.status === "done"
                          ? stamp(i.time)
                          : i.status === "running"
                            ? "生成中"
                            : "生成失败"}
                        {(i.quantity ?? 1) > 1
                          ? ` · ${i.slot}/${i.quantity}`
                          : ""}
                      </time>
                    </div>
                  </button>
                ))}
              </Shelf>
            );
          })}
          {match("当前画布") && (
            <Shelf title="画布" Icon={Workflow} count={1}>
              <button className="drawer-line" onClick={board}>
                <span>当前画布</span>
                <time>{nodes ? `${nodes} 个节点` : "打开画布"}</time>
              </button>
            </Shelf>
          )}
        </div>
      </section>
    </>
  );
}

function Attachments({
  mode,
  v,
  set,
}: {
  mode: Mode;
  v: Draft;
  set: (p: Partial<Draft>) => void;
}) {
  const { pick, items } = useContext(Studio);
  const slot = (
    key: "first" | "last" | "refs" | "videoRef" | "audioRef",
    title: string,
    kind: AssetKind,
    id?: string,
    index = -1,
  ) => {
    const i = items.find((i) => i.id === id);
    function apply(asset?: Item) {
      if (key !== "refs") set({ [key]: asset?.id });
      else if (index === -1 && asset) set({ refs: [...v.refs, asset.id] });
      else
        set({
          refs: asset
            ? v.refs.map((ref, n) => (n === index ? asset.id : ref))
            : v.refs.filter((_, n) => n !== index),
        });
    }
    const Icon = kind === "image" ? ImagePlus : kinds[kind][1];
    return (
      <span
        key={key + index}
        className={"composer-file " + (id ? "attached" : "")}
      >
        <button title={i?.name || title} onClick={() => pick(apply, kind)}>
          {i?.kind === "image" ? <img alt="" src={url(i)} /> : <Icon />}
          <span>{title}</span>
        </button>
        {id && (
          <button aria-label={"移除" + title} onClick={() => apply()}>
            <X />
          </button>
        )}
      </span>
    );
  };
  return (
    <div className="row wrap files">
      {mode === "video" && (
        <>
          {slot("first", "首帧", "image", v.first)}
          {slot("last", "尾帧", "image", v.last)}
        </>
      )}
      {v.refs.map((id, n) => slot("refs", "参考图", "image", id, n))}
      {v.refs.length < 8 && slot("refs", "参考图", "image")}
      {mode === "video" && (
        <>
          {slot("videoRef", "参考视频", "video", v.videoRef)}
          {slot("audioRef", "参考音频", "audio", v.audioRef)}
        </>
      )}
    </div>
  );
}

function Results({ batch, agent }: { batch: Item[]; agent: boolean }) {
  const first = batch[0];
  return (
    <article className="chat-turn">
      {agent && <div className="bubble">{displayPrompt(first)}</div>}
      <div className="turn-label row">
        {agent ? <img src="/mark.svg" alt="" width={25} /> : <CheckCircle2 />}
        {first.source}
        <span>·</span>
        {first.kind === "text"
          ? "对话"
          : `${batch.length} ${first.kind === "image" ? "张图片" : "条视频"}`}
      </div>
      <div className={"output-grid " + (batch.length > 1 ? "multi" : "")}>
        {batch.map((i) => (
          <div className="output" key={i.id}>
            <Preview i={i} />
            <Actions i={i} />
          </div>
        ))}
      </div>
    </article>
  );
}

function App() {
  const [db, store] = useState<State>({ items: [], models: [], services: [] }),
    [page, go] = useState(0),
    [msg, toast] = useState(""),
    [detail, view] = useState(""),
    [picker, pick] = useState<{ type: AssetKind; select: Select }>(),
    [thread, chat] = useState(""),
    [drawer, toggle] = useState(false);
  const [mode, change] = useState<Mode>("agent"),
    [drafts, edit] = useState<Record<Mode, Draft>>({
      agent: draft(),
      image: draft("1k"),
      video: draft(),
    }),
    [chosen, select] = useState<Partial<Record<Kind, string>>>({}),
    [latest, showBatch] = useState({ image: "", video: "" }),
    [posting, wait] = useState(false);
  const timer = useRef(0),
    seq = useRef(0),
    input = useRef<HTMLTextAreaElement>(null),
    tail = useRef<HTMLDivElement>(null),
    lock = useRef(false);
  const selected = db.items.find((i) => i.id === detail),
    agent = mode === "agent",
    v = drafts[mode];
  const conversation = thread
    ? db.items.filter((i) => i.thread === thread)
    : [];
  const kind = mode === "agent" ? intent(v.prompt, conversation) : mode;
  const model =
    chosen[kind] ?? db.models.find((m) => m.kind === kind)?.id ?? "demo";
  const turns = messages(
    mode === "agent"
      ? conversation
      : db.items.filter((i) => i.kind === mode && i.batch === latest[mode]),
  );
  const busy =
    posting || turns.some((group) => group.some((i) => i.status === "running"));
  function notify(s: string) {
    toast(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => toast(""), 3500);
  }
  async function refresh() {
    const n = ++seq.current,
      state = await api<State>("state");
    if (n === seq.current) store(state);
    return state;
  }
  useEffect(() => {
    refresh().catch(() => notify("无法连接本地服务"));
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector('[role="dialog"]')) {
          pick(undefined);
          view("");
        } else toggle(false);
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  const active = db.items.some((i) => i.status === "running");
  useEffect(() => {
    if (active) {
      const t = setInterval(() => refresh().catch(() => {}), 1250);
      return () => clearInterval(t);
    }
  }, [active]);
  const lastStatus = turns
    .at(-1)
    ?.map((i) => i.status)
    .join(",");
  useEffect(() => {
    if (page === 0 && agent && turns.length)
      tail.current?.scrollIntoView({ block: "end" });
  }, [page, mode, thread, turns.length, lastStatus]);
  function patch(p: Partial<Params>) {
    const { model: next, ...rest } = p;
    if (next) select((old) => ({ ...old, [kind]: next }));
    if (Object.keys(rest).length)
      edit((old) => ({ ...old, [mode]: { ...old[mode], ...rest } }));
  }
  function navigate(n: number) {
    go(n);
    toggle(false);
    window.scrollTo(0, 0);
  }
  function resume(id: string) {
    if (posting) return;
    navigate(0);
    chat(id);
    change("agent");
    edit((old) => ({ ...old, agent: draft() }));
    requestAnimationFrame(() => input.current?.focus());
  }
  function reuse(i: Item) {
    if (posting) return;
    view("");
    navigate(0);
    const target: Mode =
      i.kind === "image" && i.status === "done"
        ? "video"
        : i.kind === "video"
          ? "video"
          : i.kind === "text" && !i.text
            ? "agent"
            : "image";
    let next = draft();
    if (i.kind === "image" && i.status === "done")
      next = { ...next, first: i.id, prompt: "镜头缓慢推进，保持画面主体稳定" };
    else if (i.text) next.prompt = i.text;
    else {
      next = {
        ...next,
        prompt: i.prompt ?? "",
        refs: i.refs ?? [],
        first: i.first,
        last: i.last,
        ratio: i.ratio ?? "16:9",
        duration: i.duration ?? 5,
        resolution:
          i.resolution ?? resolutionOf(target === "agent" ? "video" : target),
        videoRef: i.videoRef,
        audioRef: i.audioRef,
        art: i.art,
      };
      if (i.model) select((old) => ({ ...old, [i.kind]: i.model }));
    }
    change(target);
    edit((old) => ({ ...old, [target]: next }));
    requestAnimationFrame(() => input.current?.focus());
  }
  const ctx: Context = {
    ...db,
    notify,
    refresh,
    pick: (select, type = "image") => pick({ type, select }),
    open: (i) => view(i.id),
    use: reuse,
    save: async (i) => {
      try {
        await api("items/" + i.id, { saved: !i.saved }, "PATCH");
        await refresh();
        notify(i.saved ? "已移出素材库" : "已加入素材库");
      } catch (e) {
        notify((e as Error).message);
      }
    },
    saveText: async (text, name) => {
      const item = await api("text", { text, name });
      await refresh();
      return item;
    },
    optimize: async (prompt, kind) => {
      const result = await api<{ prompt: string }>("prompt/optimize", {
        prompt,
        kind,
        model: chosen.text,
      });
      notify("提示词已优化");
      return result.prompt;
    },
    run: async (p) => {
      const job = await api("jobs", p);
      while (true) {
        const out = (await refresh()).items.find((i) => i.id === job.id);
        if (!out) throw Error("任务不存在");
        if (out.status !== "running") return out;
        await new Promise((r) => setTimeout(r, 950));
      }
    },
  };
  async function send() {
    if (busy || lock.current || !v.prompt.trim()) return;
    lock.current = true;
    wait(true);
    try {
      const id = thread || crypto.randomUUID(),
        p = turn(mode, v, conversation, model, id);
      const job = await api("jobs", p);
      if (mode === "agent") {
        chat(id);
        edit((old) => ({
          ...old,
          agent: { ...old.agent, prompt: "", refs: [] },
        }));
      } else showBatch((old) => ({ ...old, [mode]: job.batch ?? job.id }));
      store((old) =>
        old.items.some((i) => i.id === job.id)
          ? old
          : { ...old, items: [job, ...old.items] },
      );
      await refresh().catch(() => notify("任务已提交，正在重新连接…"));
    } catch (e) {
      notify((e as Error).message);
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const composer = (
    <div className={"write-box " + (agent ? "chat-box" : "")}>
      <Attachments mode={mode} v={v} set={patch} />
      <div className="prompt-field">
        <textarea
          aria-label={agent ? "消息" : kinds[kind][0] + "提示词"}
          ref={input}
          placeholder={placeholder[mode]}
          value={v.prompt}
          rows={3}
          readOnly={posting}
          onChange={(e) => patch({ prompt: e.target.value, art: undefined })}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        <PromptEnhance
          key={mode + thread}
          value={v.prompt}
          kind={kind}
          onChange={(prompt) => patch({ prompt })}
          compact
        />
      </div>
      <div className="write-bottom row between">
        <div className="row wrap write-tools">
          {agent ? (
            <>
              <span className={"route " + kind}>
                {kind === "text" ? "对话" : kinds[kind][0] + "生成"}
              </span>
              <ModelChoice
                kind={kind}
                value={model}
                change={(model) => patch({ model })}
              />
            </>
          ) : (
            <Options batch v={{ ...v, kind, model }} set={patch} />
          )}
        </div>
        <button
          className="send"
          disabled={!v.prompt.trim() || busy}
          title={
            agent
              ? "发送 (Enter)"
              : `生成 ${v.quantity} ${mode === "image" ? "张图片" : "条视频"}`
          }
          aria-label={agent ? "发送" : "生成"}
          onClick={send}
        >
          {busy ? <LoaderCircle className="spin" /> : <ArrowUp />}
        </button>
      </div>
    </div>
  );
  return (
    <Studio.Provider value={ctx}>
      <aside className="studio-nav">
        <img className="logo" src="/mark.svg" alt="MantleCanvas" />
        {pages.map(([label, Icon], n) => (
          <button
            key={label}
            className={n === page ? "current" : ""}
            onClick={() => navigate(n)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </aside>
      <main className={"workspace " + (drawer ? "with-drawer" : "")}>
        <header className="row between">
          <strong>MantleCanvas</strong>
          <div className="row">
            <button
              className="new"
              disabled={posting}
              onClick={() => resume("")}
            >
              <Plus />
              新对话
            </button>
            <button
              className="drawer-toggle"
              aria-label="创作抽屉"
              title="创作抽屉"
              aria-controls="library-drawer"
              aria-expanded={drawer}
              onClick={() => toggle(!drawer)}
            >
              <PanelRight />
            </button>
          </div>
        </header>
        {page === 0 && (
          <section
            className={"creation " + (turns.length ? "has-content" : "welcome")}
          >
            {!turns.length && (
              <div className="welcome-title">
                <h1>{intro[mode][0]}</h1>
                <p>{intro[mode][1]}</p>
              </div>
            )}
            <div className="mode-tabs" role="group" aria-label="创作模式">
              {modes.map(([k, label, Icon]) => (
                <button
                  disabled={posting}
                  key={k}
                  aria-pressed={mode === k}
                  onClick={() => {
                    change(k);
                    window.scrollTo(0, 0);
                  }}
                >
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
            {!agent && composer}
            {!!turns.length && (
              <div className="responses">
                {turns.map((group) => (
                  <Results key={group[0].id} batch={group} agent={agent} />
                ))}
                <div ref={tail} />
              </div>
            )}
            {agent && composer}
          </section>
        )}
        <div hidden={page !== 1}>
          <Canvas active={page === 1} />
        </div>
        {page === 2 && (
          <section className="page">
            <h1>素材库</h1>
            <Gallery />
          </section>
        )}
        {page === 3 && <Models />}
      </main>
      {drawer && (
        <Drawer
          items={db.items}
          thread={agent && page === 0 ? thread : ""}
          close={() => toggle(false)}
          open={ctx.open}
          resume={resume}
          board={() => navigate(1)}
        />
      )}
      {picker && (
        <Modal
          wide
          title={"选择" + kinds[picker.type][0] + " · 素材与生成记录"}
          close={() => pick(undefined)}
        >
          <Gallery
            only={picker.type}
            select={(i) => {
              picker.select(i);
              pick(undefined);
            }}
          />
        </Modal>
      )}
      {selected && (
        <Modal
          wide
          title={selected.source + " · " + kinds[selected.kind][0]}
          close={() => view("")}
        >
          <Preview i={selected} />
          <p>{displayPrompt(selected)}</p>
          <Actions i={selected} />
        </Modal>
      )}
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </Studio.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
