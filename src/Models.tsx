import { useContext, useEffect, useState } from "react";
import {
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  KeyRound,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import { Studio, api, Modal, Dropdown, kinds } from "./shared";
import {
  defaultProtocol,
  endpointPath,
  followsService,
  guessKind,
  preset,
  protocols,
  resolveEndpoint,
  rootUrl,
  serviceEndpoint,
  simpleVideo,
  usage,
  uses,
} from "./catalog";
import type { ApiService, Kind, Model, RequestPath, State } from "../types";
import "./models.css";

type Row = State["models"][number];
type Dialog =
  | { type: "service"; service: ApiService }
  | { type: "discover"; service: ApiService }
  | { type: "model"; service: ApiService; row?: Row; kind: Kind };
type Save = (service: ApiService, rows?: Model[]) => Promise<void>;
const endpoint = (s: ApiService) => `services/${s.id}/models`;

function Purpose({
  kind,
  change,
  label = "模型用途",
  disabled = false,
}: {
  kind: Kind;
  change: (v: Kind) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Dropdown
      className={"svc-purpose " + kind}
      disabled={disabled}
      value={kind}
      options={uses.map((k) => [k, usage[k]])}
      change={(v) => change(v as Kind)}
      title={label}
    />
  );
}
function useSubmit() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "请求 JSON 格式不正确，请检查引号和逗号"
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    submit,
    error: error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : null,
  };
}
function PathField({
  label,
  base,
  value,
  fallback,
  onChange,
  method = "POST",
  clearLabel,
  shortcut,
}: {
  label: string;
  base: string;
  value: string;
  fallback: string;
  onChange: (value: string) => void;
  method?: "POST" | "GET";
  clearLabel?: string;
  shortcut?: boolean;
}) {
  let preview = "",
    error = "";
  if (base && (value.trim() || fallback)) {
    try {
      preview = resolveEndpoint(base, value.trim() || fallback);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  return (
    <section className="svc-path">
      <div className="row">
        <span>{label}</span>
        {shortcut && (
          <button type="button" onClick={() => onChange("/v1/videos")}>
            填入 /v1/videos
          </button>
        )}
        {clearLabel && value && (
          <button type="button" onClick={() => onChange("")}>
            {clearLabel}
          </button>
        )}
      </div>
      <label className="svc-route">
        <span>{method}</span>
        <input
          aria-label={label}
          spellCheck={false}
          value={value}
          placeholder={fallback || "同步接口留空，异步如 /v1/videos/{id}"}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {error ? (
        <small className="error">{error}</small>
      ) : (
        preview && <code>{preview}</code>
      )}
    </section>
  );
}
const pathLabels: Record<RequestPath, string> = {
  text: "文字生成路径",
  image: "图片生成路径",
  video: "视频生成路径",
  models: "模型列表路径",
};
function ServiceForm({ entry, save }: { entry: ApiService; save: Save }) {
  const [s, set] = useState({ ...entry, key: "" }),
    { busy, error, submit } = useSubmit();
  let base = "";
  try {
    base = rootUrl(s.baseUrl);
  } catch {
    // The service address is still being typed. Show example paths only.
  }
  const example = base || "https://api.example.com";
  return (
    <form
      className="svc-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() => save(s));
      }}
    >
      <label>
        服务名称
        <input
          required
          autoFocus
          value={s.name}
          placeholder="例如 88API"
          onChange={(e) => set({ ...s, name: e.target.value })}
        />
      </label>
      <label>
        API 地址
        <input
          type="url"
          required
          value={s.baseUrl}
          placeholder="https://api.example.com"
          onChange={(e) => set({ ...s, baseUrl: e.target.value })}
        />
      </label>
      <small>可以填根地址或带 /v1 的地址。更换域名或端口需重新填写密钥。</small>
      <label>
        API Key
        <input
          type="password"
          disabled={s.clearKey}
          autoComplete="new-password"
          value={s.key}
          placeholder={
            s.hasKey ? `${s.keyHint} · 留空保留` : "可留空，如本地服务"
          }
          onChange={(e) => set({ ...s, key: e.target.value })}
        />
      </label>
      <details className="svc-paths">
        <summary>自定义请求路径 · 文字、图片、视频、模型列表</summary>
        <section className="svc-fields">
          <small>
            从域名根目录开始填写，留空使用默认路径。只更新本服务中跟随默认路径的模型，单独设置的路径不变。
          </small>
          {([...uses, "models"] as const).map((key) => (
            <PathField
              key={key}
              label={pathLabels[key]}
              method={key === "models" ? "GET" : "POST"}
              base={base}
              value={s.paths?.[key] ?? ""}
              fallback={endpointPath(
                example,
                serviceEndpoint({ baseUrl: example }, key),
              )}
              onChange={(path) =>
                set({ ...s, paths: { ...s.paths, [key]: path } })
              }
              clearLabel="恢复默认"
              shortcut={key === "video"}
            />
          ))}
          <small>
            使用 /v1/videos 时，默认视频模板只发送 model、prompt、duration 和
            ratio。自定义 JSON 保持不变。
          </small>
        </section>
      </details>
      <details>
        <summary>高级鉴权</summary>
        <section className="svc-pair">
          <label>
            请求头
            <input
              value={s.header ?? "Authorization"}
              onChange={(e) => set({ ...s, header: e.target.value })}
            />
          </label>
          <label>
            密钥前缀（含空格）
            <input
              value={s.prefix ?? "Bearer "}
              onChange={(e) => set({ ...s, prefix: e.target.value })}
            />
          </label>
        </section>
        {entry.hasKey && (
          <label className="svc-clear">
            <input
              type="checkbox"
              checked={!!s.clearKey}
              onChange={(e) =>
                set({ ...s, clearKey: e.target.checked, key: "" })
              }
            />
            清除此服务的密钥
          </label>
        )}
      </details>
      <small>密钥仅保存在本机服务端，修改后对该服务下的全部模型生效。</small>
      {error}
      <button className="primary" disabled={busy}>
        {busy ? "正在保存…" : "保存 API 服务"}
      </button>
    </form>
  );
}

function ModelForm({
  entry,
  row,
  kind,
  save,
}: {
  entry: ApiService;
  row?: Row;
  kind: Kind;
  save: Save;
}) {
  const stored = "已保存的配置";
  const pathFor = (k: Kind) =>
    endpointPath(entry.baseUrl, serviceEndpoint(entry, k));
  const initialProtocol = (k: Kind) => {
    if (row?.kind !== k) return defaultProtocol(k, pathFor(k));
    if (row.customPath === true) return stored;
    // New service routes can change a legacy model's default request body.
    // Identify exact built-in templates by the saved URL and JSON; anything
    // edited by hand remains visibly labeled as its saved configuration.
    for (const name of protocols[k]) {
      const candidate = preset(entry, k, name);
      if (
        row.url === candidate.url &&
        JSON.stringify(row.body) === JSON.stringify(candidate.body)
      )
        return name;
    }
    return stored;
  };
  const draft = (k: Kind, name: string) => {
    const model = name === stored && row ? row : preset(entry, k, name);
    return {
      ...model,
      url: followsService(entry, model)
        ? ""
        : endpointPath(entry.baseUrl, model.url),
      poll: model.poll ? endpointPath(entry.baseUrl, model.poll) : "",
    };
  };
  const [protocol, select] = useState(() => initialProtocol(kind));
  const [m, set] = useState<Model>(() => ({
    ...draft(kind, initialProtocol(kind)),
    id: row?.id,
    name: row?.name ?? "",
    model: row?.model ?? "",
  }));
  const [json, edit] = useState(() => JSON.stringify(m.body, null, 2));
  useEffect(() => {
    select(initialProtocol(kind));
  }, [entry.id, entry.baseUrl, entry.paths, kind, row?.url, row?.customPath]);
  const { busy, error, submit } = useSubmit();
  function reset(k: Kind, name: string) {
    const next = draft(k, name);
    set({ ...next, id: row?.id, name: m.name, model: m.model });
    edit(JSON.stringify(next.body, null, 2));
    select(name);
  }
  function changePath(url: string) {
    set({ ...m, url });
    if (m.kind !== "video") return;
    const name = defaultProtocol("video", url.trim() || pathFor("video"));
    const previous =
      protocol === stored
        ? defaultProtocol(
            "video",
            row?.kind === "video" && !row.customPath
              ? pathFor("video")
              : row?.url || pathFor("video"),
          )
        : protocol;
    if (name === previous) return;
    // Switch the known default template along with the route, but preserve any
    // request JSON the user has edited or supplied in a saved model.
    if (
      json === JSON.stringify(preset(entry, "video", previous).body, null, 2)
    ) {
      const body = preset(entry, "video", name).body;
      set({ ...m, url, body });
      edit(JSON.stringify(body, null, 2));
      select(name);
    }
  }
  const field = (
    key: "result" | "idPath" | "statusPath",
    title: string,
    placeholder = "",
  ) => (
    <label>
      {title}
      <input
        required={key === "result"}
        value={m[key] ?? ""}
        placeholder={placeholder}
        onChange={(e) => set({ ...m, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <form
      className="svc-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit(() =>
          save(entry, [
            { ...m, customPath: !!m.url.trim(), body: JSON.parse(json) },
          ]),
        );
      }}
    >
      <div className="svc-inherit row">
        <KeyRound />
        {entry.name} · {entry.hasKey ? "共用服务密钥" : "未设置密钥"}
      </div>
      <label>
        模型 ID
        <input
          required
          autoFocus
          value={m.model}
          placeholder="粘贴服务商提供的模型 ID"
          onChange={(e) => set({ ...m, model: e.target.value })}
        />
      </label>
      <section className="svc-pair">
        <label>
          显示名称
          <input
            value={m.name}
            placeholder={m.model || "默认使用模型 ID"}
            onChange={(e) => set({ ...m, name: e.target.value })}
          />
        </label>
        <label>
          模型用途
          <Purpose kind={m.kind} change={(k) => reset(k, initialProtocol(k))} />
        </label>
      </section>
      <label>
        协议模板
        <Dropdown
          className="svc-select"
          value={protocol}
          options={[
            ...(row?.kind === m.kind ? [[stored, stored]] : []),
            ...protocols[m.kind].map((p) => [p, p]),
          ]}
          change={(p) => reset(m.kind, p)}
          title="协议模板"
        />
      </label>
      {row && row.kind !== m.kind && (
        <small>
          切换用途将使用新的协议模板。保存后，原用途下的画布节点需要重选模型。
        </small>
      )}
      <PathField
        label="生成请求路径"
        base={entry.baseUrl}
        value={m.url}
        fallback={pathFor(m.kind)}
        onChange={changePath}
        shortcut={
          m.kind === "video" &&
          defaultProtocol("video", m.url || pathFor("video")) !== simpleVideo
        }
        clearLabel="跟随服务"
      />
      <small>
        留空跟随服务。可手填 /
        开头的路径或同源完整地址。切换协议模板会重新填入路径和请求参数。
      </small>
      <details open={m.kind === "video"}>
        <summary>请求 JSON、结果路径与异步轮询</summary>
        <section className="svc-fields">
          <textarea
            aria-label="请求 JSON"
            rows={7}
            value={json}
            spellCheck={false}
            onChange={(e) => edit(e.target.value)}
          />
          <small>
            可用变量：$model、$prompt、$messages、$content、$ratio、$size（按比例与分辨率换算的像素尺寸）、$duration、$resolution（图片
            1k/2k/4k，视频
            480p–4k）、$parallel、$first、$last、$refs、$images、$videoRef、$audioRef。
          </small>
          {field("result", "结果字段路径")}
          {m.kind === "video" && (
            <small>
              按返回的 JSON 填写视频地址所在字段。若先返回任务 ID，请再填写带{" "}
              {"{id}"} 的轮询路径。
            </small>
          )}
          <PathField
            label="轮询路径"
            method="GET"
            base={entry.baseUrl}
            value={m.poll ?? ""}
            fallback=""
            onChange={(poll) => set({ ...m, poll })}
          />
          {m.poll && (
            <section className="svc-pair">
              {field("idPath", "任务 ID 路径", "id")}
              {field("statusPath", "任务状态路径", "status")}
            </section>
          )}
        </section>
      </details>
      {error}
      <button className="primary" disabled={busy}>
        {busy ? "正在保存…" : "保存模型"}
      </button>
    </form>
  );
}

function DiscoverModels({
  entry,
  rows,
  save,
  manual,
}: {
  entry: ApiService;
  rows: Row[];
  save: Save;
  manual: () => void;
}) {
  const [ids, list] = useState<string[]>(),
    [query, search] = useState(""),
    [limit, more] = useState(60),
    [issue, report] = useState("");
  const [types, assign] = useState(new Map<string, Kind>()),
    [selected, choose] = useState(new Set<string>());
  const { busy, error, submit } = useSubmit();
  useEffect(() => {
    let active = true;
    api<{ models: string[] }>(endpoint(entry))
      .then((r) => {
        if (active) list(r.models);
      })
      .catch((e) => {
        if (active) report(e.message);
      });
    return () => {
      active = false;
    };
  }, [entry.id]);
  const type = (id: string) =>
    types.get(id) ?? rows.find((m) => m.model === id)?.kind ?? guessKind(id);
  const exists = (id: string, k: Kind) =>
    rows.some((m) => m.model === id && m.kind === k);
  const results =
    ids?.filter((id) =>
      id.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  function check(id: string, on: boolean) {
    const set = new Set(selected);
    if (on) set.add(id);
    else set.delete(id);
    choose(set);
  }
  return (
    <div className="svc-discovery">
      {issue ? (
        <p role="alert" className="error">
          {issue}
        </p>
      ) : !ids ? (
        <p className="row">
          <LoaderCircle className="spin" />
          正在获取 {entry.name} 的模型列表…
        </p>
      ) : (
        <>
          <label className="svc-search row">
            <Search />
            <input
              autoFocus
              placeholder={`搜索 ${ids.length} 个可用模型`}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                more(60);
              }}
            />
          </label>
          <p>勾选需要的模型。用途根据名称预选，可以在右侧调整。</p>
          <div className="svc-list">
            {results.slice(0, limit).map((id) => {
              const k = type(id),
                added = exists(id, k);
              return (
                <div
                  key={id}
                  className={
                    "svc-choice row " + (selected.has(id) ? "picked" : "")
                  }
                >
                  <label>
                    <input
                      type="checkbox"
                      checked={added || selected.has(id)}
                      disabled={busy || added}
                      onChange={(e) => check(id, e.target.checked)}
                    />
                    <span title={id}>{id}</span>
                  </label>
                  {added && <small>已添加</small>}
                  <Purpose
                    kind={k}
                    label={id + " 用途"}
                    disabled={busy}
                    change={(next) => {
                      assign(new Map(types).set(id, next));
                      if (exists(id, next)) check(id, false);
                    }}
                  />
                </div>
              );
            })}
            {!results.length && (
              <p>
                {ids.length
                  ? "没有匹配的模型"
                  : "服务未返回可用模型，可以手动添加"}
              </p>
            )}
            {results.length > limit && (
              <button onClick={() => more(limit + 60)}>
                加载更多 · 还有 {results.length - limit} 个
              </button>
            )}
          </div>
          <small>
            导入使用本服务的默认请求路径。可在「编辑模型」中单独设置路径、请求参数和轮询。
          </small>
        </>
      )}
      {error}
      <div className="row between">
        <button disabled={busy} onClick={manual}>
          <Plus />
          手动添加
        </button>
        <button
          className="primary"
          disabled={busy || !selected.size}
          onClick={() =>
            submit(() =>
              save(
                entry,
                Array.from(selected, (id) => ({
                  ...preset(entry, type(id)),
                  model: id,
                  name: id,
                })),
              ),
            )
          }
        >
          <Check />
          添加所选模型 ({selected.size})
        </button>
      </div>
    </div>
  );
}

export default function Models() {
  const { services, models, refresh, notify } = useContext(Studio);
  const [dialog, open] = useState<Dialog>(),
    [folded, fold] = useState<Record<string, boolean>>({});
  const manual = (service: ApiService) =>
    open({ type: "model", service, kind: "text" });
  const save: Save = async (s, rows) => {
    const saved = rows
      ? await api<{ id: string }>(endpoint(s), { models: rows })
      : await api<{ id: string }>("services", s);
    await refresh();
    open(undefined);
    fold((old) => ({ ...old, [rows ? s.id : saved.id]: false }));
    notify(rows ? "已保存模型，可在对应的生成类型中选择" : "API 服务已保存");
  };
  async function remove(path: string, message: string) {
    if (confirm(message))
      try {
        await api(path, undefined, "DELETE");
        await refresh();
      } catch (e) {
        notify((e as Error).message);
      }
  }
  return (
    <section className="page api-settings">
      <div className="row between wrap">
        <h1>模型设置</h1>
        <button
          className="primary"
          onClick={() =>
            open({
              type: "service",
              service: { id: "", name: "", baseUrl: "" },
            })
          }
        >
          <Plus />
          添加 API 服务
        </button>
      </div>
      <p>
        每个服务可单独设置地址、密钥和默认请求路径。编辑模型可为它指定不同的路径。
      </p>
      {services.map((s) => {
        const rows = models.filter((m) => m.serviceId === s.id);
        return (
          <article className="svc-card" key={s.id}>
            <div className="svc-head row">
              <span className="svc-icon">
                <Server />
              </span>
              <div className="svc-info">
                <h2>{s.name}</h2>
                <code>{s.baseUrl}</code>
              </div>
              <button
                title="编辑 API 服务"
                onClick={() => open({ type: "service", service: s })}
              >
                <Pencil />
                编辑
              </button>
              <button
                title="删除 API 服务"
                onClick={() =>
                  remove(
                    "services/" + s.id,
                    `删除「${s.name}」及其 ${rows.length} 个模型？`,
                  )
                }
              >
                <Trash2 />
              </button>
            </div>
            <div className="row svc-key">
              <KeyRound />
              API Key <code>{s.keyHint || "未设置"}</code>
              {s.hasKey && <span>已配置</span>}
            </div>
            <div className="svc-head svc-toolbar row wrap">
              <button
                aria-expanded={!folded[s.id]}
                onClick={() => fold({ ...folded, [s.id]: !folded[s.id] })}
              >
                {folded[s.id] ? <ChevronRight /> : <ChevronDown />}模型{" "}
                <b>{rows.length}</b>
              </button>
              <button className="svc-outline" onClick={() => manual(s)}>
                <Plus />
                手动添加
              </button>
              <button
                className="svc-fetch"
                onClick={() => open({ type: "discover", service: s })}
              >
                <CloudDownload />
                获取可用模型
              </button>
            </div>
            {!folded[s.id] && (
              <div className="svc-rows">
                {!rows.length && (
                  <p>
                    暂无模型。可从 {serviceEndpoint(s, "models")}
                    获取，或直接填写模型 ID。
                  </p>
                )}
                {rows.map((m) => {
                  const Icon = kinds[m.kind][1],
                    edit = (kind: Kind) =>
                      open({ type: "model", service: s, kind, row: m });
                  return (
                    <div key={m.id} className="svc-model row">
                      <Icon />
                      <div className="svc-info">
                        <strong title={m.name}>{m.name}</strong>
                        {m.model !== m.name && (
                          <code title={m.model}>{m.model}</code>
                        )}
                      </div>
                      <Purpose
                        kind={m.kind}
                        label={m.model + " 用途"}
                        change={edit}
                      />
                      <button title="编辑模型" onClick={() => edit(m.kind)}>
                        <Pencil />
                      </button>
                      <button
                        title="删除模型"
                        onClick={() =>
                          remove(
                            "models/" + m.id,
                            `从 ${s.name} 移除「${m.name}」？`,
                          )
                        }
                      >
                        <Trash2 />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        );
      })}
      <div className="row svc-demo">
        <Box />
        本地演示<small>无需密钥 · 不调用外部 API</small>
      </div>
      {dialog && (
        <Modal
          title={
            dialog.type === "service"
              ? dialog.service.id
                ? "编辑 API 服务"
                : "添加 API 服务"
              : dialog.type === "discover"
                ? `${dialog.service.name} · 可用模型`
                : dialog.row
                  ? "编辑模型"
                  : "添加模型"
          }
          close={() => open(undefined)}
        >
          {dialog.type === "service" ? (
            <ServiceForm entry={dialog.service} save={save} />
          ) : dialog.type === "discover" ? (
            <DiscoverModels
              key={dialog.service.id}
              entry={dialog.service}
              rows={models.filter((m) => m.serviceId === dialog.service.id)}
              save={save}
              manual={() => manual(dialog.service)}
            />
          ) : (
            <ModelForm
              entry={dialog.service}
              row={dialog.row}
              kind={dialog.kind}
              save={save}
            />
          )}
        </Modal>
      )}
    </section>
  );
}
