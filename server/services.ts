import type { Express } from "express";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { ApiService, Model, State } from "../types";
import {
  apiBase,
  defaultProtocol,
  endpointPath,
  followsService,
  preset,
  resolveEndpoint,
  rootUrl,
  serviceEndpoint,
  uses,
} from "../src/catalog.js";

function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const trim = (v: unknown) => (typeof v === "string" ? v.trim() : "");
function servicePaths(base: string, input: ApiService["paths"]) {
  if (!input) return;
  const paths: ApiService["paths"] = {};
  for (const key of ["models", ...uses] as const) {
    const path = trim(input[key]);
    if (path) paths[key] = endpointPath(base, path);
  }
  return Object.keys(paths).length ? paths : undefined;
}
function serviceFor(db: State, id?: string) {
  const service = db.services.find((s) => s.id === id);
  requireValue(service, "API 服务不存在，请刷新后重试");
  return service;
}
// Never copy credentials into model records. Resolve at use time, including after rotation.
export function authorized(db: State, model: Model): Model {
  const s = serviceFor(db, model.serviceId);
  return {
    ...model,
    url: resolveEndpoint(s.baseUrl, model.url),
    poll: model.poll ? resolveEndpoint(s.baseUrl, model.poll) : undefined,
    key: s.key,
    header: s.header,
    prefix: s.prefix,
  };
}
export function publicState(db: State) {
  return {
    items: db.items,
    services: db.services.map(({ key, ...s }) => ({
      ...s,
      hasKey: !!key,
      keyHint:
        key && key.length > 8
          ? "•••••••• " + key.slice(-4)
          : key
            ? "••••••••"
            : "",
    })),
    models: db.models.map(({ key, ...m }) => ({
      ...m,
      hasKey: !!db.services.find((s) => s.id === m.serviceId)?.key,
    })),
  };
}
function legacyService(services: ApiService[], m: Model) {
  const url = new URL(m.url),
    baseUrl = rootUrl(url.origin + url.pathname);
  const header = m.header || "Authorization",
    prefix = m.prefix ?? "Bearer ",
    key = m.key || "";
  const existing = services.find(
    (s) =>
      s.baseUrl === baseUrl &&
      (s.key || "") === key &&
      (s.header || "Authorization").toLowerCase() === header.toLowerCase() &&
      (s.prefix ?? "Bearer ") === prefix,
  );
  if (existing) return existing;
  const name = url.hostname === "api.88api.net" ? "88API" : url.host;
  const service = { id: randomUUID(), name, baseUrl, key, header, prefix };
  services.push(service);
  return service;
}
export function migrateServices(db: State) {
  let changed = !db.services;
  db.services ??= [];
  for (const m of db.models) {
    if (!m.serviceId) {
      m.serviceId = legacyService(db.services, m).id;
      changed = true;
    }
    if ("key" in m || "header" in m || "prefix" in m) {
      delete m.key;
      delete m.header;
      delete m.prefix;
      delete m.clearKey;
      delete m.hasKey;
      changed = true;
    }
  }
  return changed;
}
function putModel(list: State["models"], s: ApiService, m: Model) {
  const model = trim(m.model);
  requireValue(uses.includes(m.kind) && model, "请填写模型 ID 并选择用途");
  const prev = list.find((v) => v.id === m.id);
  requireValue(!m.id || prev?.serviceId === s.id, "模型不属于该服务");
  requireValue(
    !list.some(
      (v) =>
        v.id !== m.id &&
        v.model === model &&
        v.kind === m.kind &&
        v.serviceId === s.id,
    ),
    "该模型已添加到此用途",
  );
  const inherited = serviceEndpoint(s, m.kind),
    path = trim(m.url),
    url = path ? resolveEndpoint(s.baseUrl, path) : inherited,
    defaults = preset(s, m.kind, defaultProtocol(m.kind, url)),
    body = m.body === undefined ? defaults.body : m.body;
  requireValue(
    body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.keys(body).length,
    "请求 JSON 应为非空对象",
  );
  const pollPath = trim(m.poll);
  const poll = pollPath ? resolveEndpoint(s.baseUrl, pollPath) : undefined;
  if (poll) requireValue(poll.includes("{id}"), "轮询地址需包含 {id}");
  const record = {
    id: prev?.id || randomUUID(),
    serviceId: s.id,
    model,
    kind: m.kind,
    name: trim(m.name) || model,
    url,
    customPath: !!path && (m.customPath === true || url !== inherited),
    body,
    result: trim(m.result) || defaults.result,
    poll,
    idPath: trim(m.idPath) || undefined,
    statusPath: trim(m.statusPath) || undefined,
  };
  if (prev) list[list.indexOf(prev)] = record;
  else list.push(record);
  return record.id;
}
export function registerServices(app: Express, db: State, save: () => void) {
  app.post("/api/services", (req, res) => {
    const input = req.body as ApiService,
      old = db.services.find((s) => s.id === input.id);
    requireValue(!input.id || old, "服务不存在");
    const name = trim(input.name),
      baseUrl = rootUrl(trim(input.baseUrl)),
      newKey = trim(input.key);
    requireValue(name, "请填写服务名称");
    if (old?.key && new URL(old.baseUrl).origin !== new URL(baseUrl).origin)
      requireValue(
        newKey || input.clearKey,
        "更换服务域名或端口时请重新填写或清除密钥",
      );
    const s: ApiService = {
      id: old?.id || randomUUID(),
      name,
      baseUrl,
      paths: servicePaths(baseUrl, input.paths ?? old?.paths),
      key: input.clearKey ? "" : newKey || old?.key || "",
      header: trim(input.header) || old?.header || "Authorization",
      prefix: input.prefix ?? old?.prefix ?? "Bearer ",
    };
    requireValue(
      /^[\w-]+$/.test(s.header!) &&
        typeof s.prefix === "string" &&
        !/[\r\n]/.test(s.prefix + s.key),
      "请检查鉴权请求头和密钥格式",
    );
    if (old) {
      const rebase = (value: string) => {
        if (old.baseUrl === baseUrl) return value;
        const previous = apiBase(old.baseUrl);
        const next = value.startsWith(previous + "/")
          ? apiBase(baseUrl) + value.slice(previous.length)
          : value.startsWith(old.baseUrl + "/")
            ? baseUrl + value.slice(old.baseUrl.length)
            : new URL(baseUrl).origin +
              value.slice(new URL(old.baseUrl).origin.length);
        return resolveEndpoint(baseUrl, next);
      };
      db.models = db.models.map((m) => {
        if (
          m.serviceId !== s.id ||
          (old.baseUrl === baseUrl && old.paths?.[m.kind] === s.paths?.[m.kind])
        )
          return m;
        const poll = m.poll && rebase(m.poll);
        if (!followsService(old, m)) {
          const url = m.customPath
            ? resolveEndpoint(baseUrl, endpointPath(old.baseUrl, m.url))
            : rebase(m.url);
          return { ...m, url, customPath: true, poll };
        }
        const next = preset(s, m.kind);
        // Only update the body of an untouched default video template.
        const usePreset =
          m.kind === "video" &&
          defaultProtocol(m.kind, m.url) !==
            defaultProtocol(m.kind, next.url) &&
          isDeepStrictEqual(m.body, preset(old, m.kind).body);
        return {
          ...m,
          url: next.url,
          body: usePreset ? next.body : m.body,
          poll,
        };
      });
    }
    if (old) db.services[db.services.indexOf(old)] = s;
    else db.services.unshift(s);
    save();
    res.json({ id: s.id });
  });
  app.get("/api/services/:id/models", async (req, res) => {
    const s = serviceFor(db, req.params.id),
      headers: Record<string, string> = { Accept: "application/json" };
    if (s.key)
      headers[s.header || "Authorization"] = (s.prefix ?? "Bearer ") + s.key;
    res.set("Cache-Control", "no-store");
    try {
      const response = await fetch(serviceEndpoint(s, "models"), {
        headers,
        signal: AbortSignal.timeout(18000),
        redirect: "error",
      });
      if (!response.ok) {
        res.status(502).json({
          error: `获取模型失败（HTTP ${response.status}），请检查地址和鉴权，也可手动添加`,
        });
        return;
      }
      const data = await response.json(),
        rows = Array.isArray(data) ? data : (data?.data ?? data?.models);
      if (!Array.isArray(rows)) {
        res.status(502).json({ error: "服务未返回兼容的模型列表，请手动添加" });
        return;
      }
      const ids = new Set<string>();
      for (const row of rows) {
        const id = trim(typeof row === "string" ? row : row?.id);
        if (id && (!s.key || !id.includes(s.key))) ids.add(id);
      }
      res.json({ models: [...ids] });
    } catch {
      res
        .status(502)
        .json({ error: "无法读取模型列表，请检查服务地址或手动添加模型" });
    }
  });
  app.post("/api/services/:id/models", (req, res) => {
    const service = serviceFor(db, req.params.id),
      pending = [...db.models];
    const batch: Model[] = req.body.models ?? [req.body];
    requireValue(
      Array.isArray(batch) && batch.length > 0 && batch.length <= 200,
      "请一次选择 1 至 200 个模型",
    );
    const ids = batch.map((m) => putModel(pending, service, m));
    db.models = pending;
    save();
    res.json({ id: ids[0], ids });
  });
  // Older clients posting a complete model still get a service-backed entry.
  app.post("/api/models", (req, res) => {
    const m = req.body as Model,
      prev = db.models.find((v) => v.id === m.id),
      services = [...db.services];
    const old = prev ? serviceFor(db, prev.serviceId) : undefined;
    const service =
      old && !m.key && !m.clearKey && prev?.url === m.url
        ? old
        : legacyService(services, m);
    const pending = db.models.map((v) =>
      v === prev ? { ...v, serviceId: service.id } : v,
    );
    const id = putModel(pending, service, m);
    db.models = pending;
    db.services = services;
    save();
    res.json({ id });
  });
  app.delete("/api/models/:id", (req, res) => {
    db.models = db.models.filter((m) => m.id !== req.params.id);
    save();
    res.json({});
  });
  app.delete("/api/services/:id", (req, res) => {
    db.models = db.models.filter((m) => m.serviceId !== req.params.id);
    db.services = db.services.filter((s) => s.id !== req.params.id);
    save();
    res.json({});
  });
}
