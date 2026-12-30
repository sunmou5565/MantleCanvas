import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Image,
  Video,
  Type,
  ChevronDown,
  Plus,
  X,
  Search,
  Bookmark,
  Download,
  ArrowUpRight,
  Expand,
  LoaderCircle,
  FileText,
  Check,
  Upload,
  RectangleHorizontal,
  Clock,
  Box,
  ImagePlus,
  Music,
  WandSparkles,
  MonitorPlay,
  Layers3,
  Check as SelectCheck,
} from "lucide-react";
import type { Item, Params, State, Kind, AssetKind } from "../types";
import type { LucideIcon } from "lucide-react";
import { resolutionOf, resolutions, serviceOptions } from "./catalog";
type Select = (i: Item) => void;
export type Context = State & {
  pick: (cb: Select, type?: AssetKind) => void;
  open: Select;
  use: Select;
  save: Select;
  refresh: () => Promise<State>;
  notify: (msg: string) => void;
  run: (v: Params) => Promise<Item>;
  optimize: (prompt: string, kind: Kind) => Promise<string>;
  saveText: (text: string, name?: string) => Promise<Item>;
};
type Editor = {
  v: Params;
  set: (p: Partial<Params>) => void;
  compact?: boolean;
  batch?: boolean;
};
export const Studio = createContext<Context>(null!);
export const kinds: Record<AssetKind, [string, LucideIcon]> = {
  image: ["图片", Image],
  video: ["视频", Video],
  text: ["文字", Type],
  audio: ["音频", Music],
};
export const keys: Kind[] = ["image", "video", "text"];
export const defaults: Params = {
  kind: "image",
  model: "demo",
  prompt: "",
  refs: [],
  ratio: "16:9",
  duration: 5,
  resolution: "720p",
  parallel: 1,
};
export const url = (i: Item) =>
  i.ext
    ? `/media/${i.id}${i.ext}`
    : `data:text/plain;charset=utf-8,${encodeURIComponent(i.text || "")}`;
export async function api<T = Item>(
  endpoint: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch("/api/" + endpoint, {
    method,
    body: form ? body : JSON.stringify(body),
    headers: form ? {} : { "Content-Type": "application/json" },
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "请求失败");
  return result;
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  return (
    <div
      className="overlay"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <section
        className={"modal " + (wide ? "wide" : "")}
        role="dialog"
        aria-label={title}
      >
        <div className="row between">
          <h2>{title}</h2>
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Choice({
  icon: Icon,
  value,
  options,
  change,
  title,
}: {
  icon: LucideIcon;
  value: string;
  options: string[][];
  change: (s: string) => void;
  title: string;
}) {
  return (
    <Dropdown
      className="choice"
      icon={Icon}
      value={value}
      options={options}
      change={change}
      title={title}
    />
  );
}
type Placement = {
  top: number;
  left: number;
  width: number;
  side: "top" | "bottom";
};
export function Dropdown({
  icon: Icon,
  value,
  options,
  change,
  title,
  className = "choice",
  disabled = false,
}: {
  icon?: LucideIcon;
  value: string;
  options: string[][];
  change: (value: string) => void;
  title: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [pos, setPos] = useState<Placement | null>(null),
    root = React.useRef<HTMLDivElement>(null),
    trigger = React.useRef<HTMLButtonElement>(null),
    pop = React.useRef<HTMLDivElement>(null);
  const selected = options.find(([id]) => id === value);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const place = () => {
    const a = trigger.current,
      p = pop.current;
    if (!a || !p) return;
    const r = a.getBoundingClientRect(),
      gap = 8,
      margin = 8,
      below = window.innerHeight - r.bottom - gap - margin,
      above = r.top - gap - margin,
      side = p.offsetHeight > below && above > below ? "top" : "bottom";
    setPos({
      top: side === "bottom" ? r.bottom + gap : r.top - gap - p.offsetHeight,
      left: Math.max(
        margin,
        Math.min(r.left, window.innerWidth - p.offsetWidth - margin),
      ),
      width: r.width,
      side,
    });
  };
  useLayoutEffect(() => {
    if (open) place();
  }, [open, options.length]);
  useEffect(() => {
    if (!open) return;
    const track = () => requestAnimationFrame(place);
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !pop.current?.contains(t))
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", track, true);
    document.addEventListener("wheel", track, { capture: true, passive: true });
    window.addEventListener("resize", track);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", track, true);
      document.removeEventListener("wheel", track, true);
      window.removeEventListener("resize", track);
    };
  }, [open]);
  const placed = pos !== null;
  useLayoutEffect(() => {
    if (!open || !placed || !pop.current) return;
    (
      pop.current.querySelector<HTMLElement>('[aria-selected="true"]') ??
      pop.current.querySelector<HTMLElement>('[role="option"]')
    )?.focus();
  }, [open, placed]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  useEffect(() => {
    if (!open) return;
    // Capture phase: the open menu handles keys before page-level shortcuts.
    const key = (e: KeyboardEvent) => {
      const items = Array.from(
        pop.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
      );
      if (!items.length) return;
      const inList = pop.current?.contains(document.activeElement),
        i = items.indexOf(document.activeElement as HTMLElement);
      const move = (next: number) => {
        e.preventDefault();
        e.stopPropagation();
        items[(next + items.length) % items.length]?.focus();
      };
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === "ArrowDown") move(inList ? i + 1 : 0);
      else if (e.key === "ArrowUp") move(inList ? i - 1 : items.length - 1);
      else if (e.key === "Home") move(0);
      else if (e.key === "End") move(items.length - 1);
      else if (e.key === "Tab") close();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [open]);
  return (
    <div className="dropdown" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={"dropdown-trigger " + className}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={title}
        title={title}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {Icon && <Icon />}
        <span className="dropdown-label">{selected?.[1] || "请选择"}</span>
        <ChevronDown size={13} className="dropdown-caret" />
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            className="dropdown-popover"
            role="listbox"
            aria-label={title}
            data-side={pos?.side}
            style={{
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              minWidth: pos?.width,
              visibility: pos ? "visible" : "hidden",
            }}
          >
            {options.map(([id, text]) => (
              <button
                type="button"
                role="option"
                aria-selected={id === value}
                className={
                  "dropdown-option " + (id === value ? "selected" : "")
                }
                key={id}
                onClick={() => {
                  change(id);
                  close();
                }}
              >
                <span>{text}</span>
                {id === value && <SelectCheck />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
export function ModelChoice({
  kind,
  value,
  change,
}: {
  kind: Kind;
  value: string;
  change: (value: string) => void;
}) {
  const { models, services } = useContext(Studio);
  const [open, setOpen] = useState(false),
    [query, search] = useState(""),
    root = React.useRef<HTMLDivElement>(null),
    searchBox = React.useRef<HTMLInputElement>(null);
  const allOptions = serviceOptions(models, value, kind, services).flatMap(
    (group) => group.options,
  );
  const selected = allOptions.find((option) => option.id === value);
  const groups = serviceOptions(models, value, kind, services, query);
  if (!selected)
    groups.unshift({
      label: "当前选择",
      options: [{ id: value, label: "请重选模型", selected: true }],
    });
  const filtered = groups
    .flatMap((group) => group.options)
    .filter((option) => option.id !== value || !!selected);
  useEffect(() => {
    if (!open) return;
    search("");
    requestAnimationFrame(() => searchBox.current?.focus());
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="model-select" ref={root}>
      <button
        type="button"
        className="model-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`选择${kinds[kind][0]}模型`}
        onClick={() => setOpen(!open)}
      >
        <Box />
        <span>{selected?.label ?? "选择模型"}</span>
        <ChevronDown className={open ? "rotated" : ""} />
      </button>
      {open && (
        <div
          className="model-popover"
          role="listbox"
          aria-label={`选择${kinds[kind][0]}模型`}
        >
          <label className="model-search">
            <Search />
            <input
              ref={searchBox}
              placeholder="搜索模型..."
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filtered[0]) {
                  change(filtered[0].id);
                  setOpen(false);
                }
              }}
            />
            {query && (
              <button type="button" title="清空搜索" onClick={() => search("")}>
                <X />
              </button>
            )}
          </label>
          <div className="model-options">
            {groups.map((group) => (
              <section className="model-group" key={group.label}>
                <h4>{group.label}</h4>
                {group.options.map((option) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={option.id === value}
                    className={
                      "model-option " + (option.id === value ? "selected" : "")
                    }
                    key={option.id}
                    title={option.label}
                    onClick={() => {
                      change(option.id);
                      setOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {option.id === value && <SelectCheck />}
                  </button>
                ))}
              </section>
            ))}
            {groups.length === 0 && (
              <div className="model-empty">没有找到匹配模型</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export function Options({ v, set, batch = false }: Editor) {
  return (
    <div className="row wrap options">
      <ModelChoice
        kind={v.kind}
        value={v.model}
        change={(model) => set({ model })}
      />
      {v.kind !== "text" && (
        <Choice
          title="画面比例"
          icon={RectangleHorizontal}
          value={v.ratio}
          options={["16:9", "9:16", "1:1"].map((x) => [x, x])}
          change={(ratio) => set({ ratio })}
        />
      )}
      {v.kind === "video" && (
        <>
          <Choice
            title="视频分辨率"
            icon={MonitorPlay}
            value={resolutionOf("video", v.resolution)}
            options={resolutions.video.map((x) => [x, x.toUpperCase()])}
            change={(resolution) => set({ resolution })}
          />
          <Choice
            title="视频时长"
            icon={Clock}
            value={String(v.duration)}
            options={[3, 4, 5, 6, 8, 10, 12, 15].map((x) => [
              String(x),
              x + " 秒",
            ])}
            change={(x) => set({ duration: Number(x) })}
          />
          {!batch && (
            <Choice
              title="并行数量"
              icon={Layers3}
              value={String(v.parallel || 1)}
              options={[1, 2, 3, 4].map((x) => [String(x), `${x} 个并行任务`])}
              change={(parallel) => set({ parallel: Number(parallel) })}
            />
          )}
        </>
      )}
      {v.kind === "image" && (
        <Choice
          title="图片分辨率"
          icon={Expand}
          value={resolutionOf("image", v.resolution)}
          options={resolutions.image.map((x) => [x, x.toUpperCase()])}
          change={(resolution) => set({ resolution })}
        />
      )}
      {batch && v.kind !== "text" && (
        <Choice
          title="生成数量"
          icon={Layers3}
          value={String(v.quantity ?? 1)}
          options={[1, 2, 3, 4].map((n) => [
            String(n),
            `${n} ${v.kind === "image" ? "张" : "条"}`,
          ])}
          change={(quantity) => set({ quantity: Number(quantity) })}
        />
      )}
    </div>
  );
}
export function PromptEnhance({
  value,
  kind,
  onChange,
  compact = false,
}: {
  value: string;
  kind: Kind;
  onChange: (value: string) => void;
  compact?: boolean;
}) {
  const { optimize, notify } = useContext(Studio);
  const [busy, setBusy] = useState(false);
  async function enhance() {
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      onChange(await optimize(value, kind));
    } catch (error) {
      notify((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className={`prompt-enhance ${compact ? "compact" : ""}`}
      title="AI 一键优化提示词"
      aria-label="AI 一键优化提示词"
      disabled={busy || !value.trim()}
      onClick={enhance}
    >
      {busy ? <LoaderCircle className="spin" /> : <WandSparkles />}
      {!compact && (busy ? "优化中" : "AI 优化")}
    </button>
  );
}
export function Inputs({ v, set, compact = false }: Editor) {
  const { items, pick } = useContext(Studio);
  const slot = (key: string, title: string, id?: string, index?: number) => {
    const img = items.find((i) => i.id === id);
    const assign = (item: Item | null) =>
      set(
        key === "refs"
          ? {
              refs: item
                ? [...v.refs, item.id]
                : v.refs.filter((_, i) => i !== index),
            }
          : { [key]: item?.id },
      );
    return (
      <div key={key + index} className={"slot " + (img ? "filled" : "")}>
        <button title={title} onClick={() => pick(assign)}>
          {img ? (
            <img src={url(img)} />
          ) : key === "refs" ? (
            <ImagePlus />
          ) : (
            <Plus />
          )}
          {(!compact || !img) && <span>{title}</span>}
        </button>
        {img && (
          <button className="remove" title="移除" onClick={() => assign(null)}>
            <X size={12} />
          </button>
        )}
      </div>
    );
  };
  return (
    <div className="row wrap slots">
      {v.kind === "video" && (
        <>
          {slot("first", "首帧", v.first)}
          {slot("last", "尾帧", v.last)}
        </>
      )}
      {v.refs.map((id, i) => slot("refs", "参考图", id, i))}
      {v.refs.length < 8 && slot("refs", "参考图")}
    </div>
  );
}
export function PromptField({
  value,
  kind,
  onChange,
  placeholder,
  rows = 4,
  onKeyDown,
}: {
  value: string;
  kind: Kind;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
}) {
  return (
    <div className="prompt-field">
      <textarea
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <PromptEnhance value={value} kind={kind} onChange={onChange} compact />
    </div>
  );
}
export function Preview({ i, small = false }: { i: Item; small?: boolean }) {
  const { open } = useContext(Studio);
  if (i.status === "running")
    return (
      <p className="row">
        <LoaderCircle className="spin" />
        正在生成…
      </p>
    );
  if (i.status === "error") return <p className="error">{i.error}</p>;
  if (i.kind === "audio")
    return (
      <audio
        controls
        preload="metadata"
        src={url(i)}
        onClick={(e) => e.stopPropagation()}
      />
    );
  return i.kind === "text" ? (
    <p className="copy" onClick={() => small && open(i)}>
      {i.text}
    </p>
  ) : i.kind === "video" ? (
    <video controls playsInline src={url(i)} />
  ) : (
    <img
      className="preview"
      src={url(i)}
      onClick={() => open(i)}
      alt={i.name}
    />
  );
}
export function Actions({ i }: { i: Item }) {
  const { save, use, open } = useContext(Studio);
  return (
    <div className="row actions">
      {i.status === "done" && (
        <>
          <button
            title={i.saved ? "移出素材库" : "加入素材库"}
            onClick={() => save(i)}
          >
            {i.saved ? <Check /> : <Bookmark />}
            {i.saved ? "已入库" : "入库"}
          </button>
          <a title="下载" href={url(i)} download={i.id + (i.ext || ".txt")}>
            <Download />
          </a>
        </>
      )}
      {i.kind !== "audio" && i.status !== "running" && (
        <button onClick={() => use(i)}>
          <ArrowUpRight />
          {i.kind === "image" && i.status === "done"
            ? "图生视频"
            : i.text
              ? "用作提示"
              : "复用"}
        </button>
      )}
      {i.status === "done" && <button onClick={() => open(i)}>详情</button>}
    </div>
  );
}
const accepted: Record<AssetKind, string> = {
  image: "image/png,image/webp,image/jpeg,image/gif",
  video: "video/mp4,video/webm",
  audio: "audio/mpeg,audio/wav,audio/ogg,audio/mp4,.m4a",
  text: ".txt",
};
export function Import({
  onDone,
  only,
}: {
  onDone?: Select;
  only?: AssetKind;
}) {
  const { refresh, notify } = useContext(Studio);
  const [busy, set] = useState(false);
  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    set(true);
    try {
      for (const file of files) {
        const f = new FormData();
        f.append("file", file);
        const i = await api("upload", f);
        if (only && i.kind !== only)
          throw Error("请选择" + kinds[only][0] + "素材");
        onDone?.(i);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      await refresh();
      set(false);
    }
  }
  return (
    <label className="btn primary">
      <Upload />
      {busy ? "导入中" : "导入素材"}
      <input
        hidden
        disabled={busy}
        type="file"
        multiple={!only}
        accept={only ? accepted[only] : Object.values(accepted).join(",")}
        onChange={upload}
      />
    </label>
  );
}
export function Gallery({
  only,
  select,
  history = false,
}: {
  only?: AssetKind;
  select?: Select;
  history?: boolean;
}) {
  const { items, open } = useContext(Studio);
  const [q, query] = useState(""),
    [type, filter] = useState("");
  const list = items.filter(
    (i) =>
      (only
        ? i.kind === only && i.status === "done"
        : history
          ? i.prompt
          : i.saved) &&
      (!type || i.kind === type) &&
      i.name.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <div className="row between wrap tools">
        <div className="row">
          {!only &&
            ["", ...keys, ...(history ? [] : ["audio"])].map((k) => (
              <button
                key={k}
                className={type === k ? "active" : ""}
                onClick={() => filter(k)}
              >
                {k ? kinds[k as AssetKind][0] : "全部"}
              </button>
            ))}
        </div>
        <div className="row wrap">
          <input
            className="search"
            placeholder="搜索名称或提示词"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          {!history && <Import only={only} onDone={select} />}
        </div>
      </div>
      {!list.length ? (
        <div className="empty">
          <FileText size={32} />
          <p>
            {q
              ? "没有找到匹配的素材"
              : history
                ? "还没有生成记录"
                : "还没有素材，可以导入文件或将生成结果入库"}
          </p>
        </div>
      ) : (
        <div className="gallery">
          {list.map((i) => (
            <article key={i.id} className="tile">
              <div
                className="thumb"
                onClick={() => (select ? select(i) : open(i))}
              >
                {only === "image" ? (
                  <img src={url(i)} />
                ) : (
                  <Preview i={i} small={!only} />
                )}
              </div>
              <div
                className="caption"
                onClick={() => (select ? select(i) : open(i))}
              >
                {i.name}
              </div>
              {only ? (
                <button onClick={() => select?.(i)}>
                  选择此{kinds[i.kind][0]}
                </button>
              ) : (
                <Actions i={i} />
              )}
            </article>
          ))}
        </div>
      )}
    </>
  );
}
