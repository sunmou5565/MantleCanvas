import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createApp } from "../server/app";
import {
  rootUrl,
  apiBase,
  preset,
  serviceOptions,
  serviceEndpoint,
  resolveEndpoint,
} from "../src/catalog";
import type { ApiService, State, Item } from "../types";

async function listen(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}
async function workspace(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mantle-services-"));
  t.after(async () => {
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 120,
    });
  });
  return root;
}
function api(base: string) {
  return (route: string, body?: unknown) =>
    fetch(
      `${base}/api/${route}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
}

test("旧配置按服务、鉴权分组，模型和历史引用不变，重启后分组稳定", async (t) => {
  const root = await workspace(t),
    store = path.join(root, "studio.json"),
    url = "https://example.test/gateway";
  const records = [
    {
      ...preset(url, "text"),
      id: "a",
      model: "chat",
      name: "文字",
      key: "example-key-a",
    },
    {
      ...preset(url, "image"),
      id: "b",
      model: "vision",
      name: "图片",
      key: "example-key-a",
    },
    {
      ...preset(url, "video"),
      id: "c",
      model: "film",
      name: "视频",
      key: "example-key-b",
    },
    {
      ...preset(url, "video"),
      id: "d",
      model: "film",
      name: "另一种鉴权",
      key: "example-key-a",
      header: "X-Api-Key",
      prefix: "",
    },
  ];
  await fs.writeFile(
    store,
    JSON.stringify({
      models: records,
      items: [{ id: "old", model: "a", status: "done" }],
    }),
  );
  const first = api(await listen(t, createServer(createApp(root))));
  const state = (await (await first("state")).json()) as State;
  assert.equal(state.services.length, 3);
  assert.equal(state.models[0].serviceId, state.models[1].serviceId);
  assert.deepEqual(
    state.models.map((m) => m.id),
    ["a", "b", "c", "d"],
  );
  assert.equal(state.items[0].model, "a");
  assert(state.services.every((s) => s.hasKey));
  assert(!JSON.stringify(state).includes("example-key"));
  const disk = JSON.parse(await fs.readFile(store, "utf8")) as State;
  assert(disk.models.every((m) => !("key" in m)));
  assert.equal(disk.services[0].baseUrl, url);
  const second = api(await listen(t, createServer(createApp(root))));
  assert.deepEqual(await (await second("state")).json(), state);
});

test("服务端列举、批量添加、用途编辑和生成共用服务鉴权，更新 Key 后即时生效", async (t) => {
  const calls: { path?: string; auth?: string; model?: string }[] = [];
  const host = await listen(
    t,
    createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const model = body ? JSON.parse(body).model : undefined;
      calls.push({
        path: req.url,
        auth: req.headers["x-token"] as string,
        model,
      });
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/v1/models")
        res.end(
          JSON.stringify({
            data: [
              { id: "writer" },
              { id: "artist" },
              { id: "clip" },
              { id: "writer" },
              null,
            ],
          }),
        );
      else if (req.url === "/v1/chat/completions")
        res.end(
          JSON.stringify({ choices: [{ message: { content: "文本成功" } }] }),
        );
      else if (req.url === "/v1/images/generations")
        res.end(
          JSON.stringify({
            data: [
              {
                b64_json: (await fs.readFile("public/art/hero.webp")).toString(
                  "base64",
                ),
              },
            ],
          }),
        );
      else if (req.url === "/v1/videos/generations")
        res.end(
          JSON.stringify({
            data: { url: Buffer.from("0000ftypmp42").toString("base64") },
          }),
        );
      else res.writeHead(404).end();
    }),
  );
  const request = api(
    await listen(t, createServer(createApp(await workspace(t)))),
  );
  const state = async (): Promise<State> => (await request("state")).json();
  const service = {
    baseUrl: host + "/v1/",
    key: "fake-local-secret",
    name: "Local test",
    header: "X-Token",
    prefix: "Unit ",
  };
  const { id } = await (await request("services", service)).json();
  assert.ok(id);
  const route = `services/${id}/models`;
  assert.deepEqual((await (await request(route)).json()).models, [
    "writer",
    "artist",
    "clip",
  ]);
  assert.equal(calls[0].auth, "Unit fake-local-secret");
  const entries = [
    { model: "writer", kind: "text" },
    { model: "artist", kind: "image" },
    { model: "clip", kind: "video" },
  ];
  assert.equal(
    (await request(route, { models: [entries[0], entries[0]] })).status,
    400,
  );
  assert.equal((await state()).models.length, 0);
  const { ids } = await (await request(route, { models: entries })).json();
  assert.equal(ids.length, 3);
  const saved = (await state()).services[0];
  assert.equal(
    (
      await request("services", {
        ...saved,
        baseUrl: "https://other.example.test",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(route, {
        model: "bad",
        kind: "text",
        url: "https://other.example.test/v1/chat/completions",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(route, {
        model: "bad",
        kind: "video",
        poll: "https://other.example.test/{id}",
      })
    ).status,
    400,
  );
  assert.equal(
    (await request("services", { ...saved, key: "changed-local-secret" }))
      .status,
    200,
  );
  assert.equal(
    (
      await (
        await request("prompt/optimize", { kind: "image", prompt: "夕阳" })
      ).json()
    ).prompt,
    "文本成功",
  );
  for (const model of (await state()).models) {
    const response = await request("jobs", {
      model: model.id,
      kind: model.kind,
      prompt: "local test",
    });
    assert.equal(response.status, 202);
    const job = (await response.json()) as Item;
    let result = job;
    for (let n = 0; n < 100 && result.status === "running"; n++) {
      await delay(20);
      result = (await state()).items.find((i) => i.id === job.id)!;
    }
    assert.equal(result.status, "done", result.error);
    assert.equal(result.kind, model.kind);
  }
  assert.deepEqual(
    calls.slice(1).map((c) => c.model),
    ["writer", "writer", "artist", "clip"],
  );
  assert(calls.slice(1).every((c) => c.auth === "Unit changed-local-secret"));
  assert.equal(
    (await request(route, { id: ids[1], model: "artist", kind: "video" }))
      .status,
    200,
  );
  const changed = (await state()).models.find((m) => m.id === ids[1])!;
  assert.equal(changed.kind, "video");
  assert.equal(changed.url, host + "/v1/videos/generations");
  assert.equal(
    (
      await request("jobs", {
        model: ids[1],
        kind: "image",
        prompt: "must fail",
      })
    ).status,
    400,
  );
  assert.equal(
    (await request(route, { model: "artist", kind: "image" })).status,
    200,
  );
  assert.equal((await state()).models.length, 4);
  assert.equal(
    (await request("services", { ...saved, clearKey: true })).status,
    200,
  );
  assert.equal((await state()).services[0].hasKey, false);
});
test("常用服务地址不会重复追加版本路径", () => {
  for (const suffix of [
    "",
    "/",
    "/v1",
    "/v1/",
    "/v1/v1/chat/completions",
    "/v1/images/generations",
    "/v1/models",
  ])
    assert.equal(
      apiBase(rootUrl("https://example.test" + suffix)),
      "https://example.test/v1",
    );
  assert.equal(
    apiBase(rootUrl("https://example.test/api/v3/contents/generations/tasks")),
    "https://example.test/api/v3",
  );
});

test("自定义路径从域名根目录解析，保留版本、查询参数和轮询占位符", () => {
  const baseUrl = "https://relay.test/gateway/v3";
  assert.equal(
    serviceEndpoint({ baseUrl }, "image"),
    baseUrl + "/images/generations",
  );
  assert.equal(
    resolveEndpoint(baseUrl, " /v1/videos "),
    "https://relay.test/v1/videos",
  );
  assert.equal(
    resolveEndpoint(baseUrl, "v2/tasks/{id}?format=json"),
    "https://relay.test/v2/tasks/{id}?format=json",
  );
  assert.equal(
    resolveEndpoint(baseUrl, baseUrl + "/media"),
    baseUrl + "/media",
  );
  for (const invalid of [
    "//elsewhere.test/videos",
    "https://elsewhere.test/create",
    "https://user@relay.test/create",
    "http://relay.test/path",
    "/v1/test#bad",
    "/\\relay.test/videos",
  ]) {
    assert.throws(() => resolveEndpoint(baseUrl, invalid));
  }
});

test("两个中转站分别使用自己的路径，/v1/videos 按精简模板提交时长和比例", async (t) => {
  const calls: {
    method?: string;
    path?: string;
    auth?: string;
    body?: unknown;
  }[] = [];
  const host = await listen(
    t,
    createServer(async (req, res) => {
      let raw = "";
      for await (const part of req) raw += part;
      calls.push({
        method: req.method,
        path: req.url,
        auth: req.headers.authorization,
        body: raw ? JSON.parse(raw) : undefined,
      });
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET")
        res.end(JSON.stringify({ data: [{ id: "your-video-model" }] }));
      else
        res.end(
          JSON.stringify({
            data: { url: Buffer.from("0000ftypmp42").toString("base64") },
          }),
        );
    }),
  );
  const root = await workspace(t);
  const request = api(await listen(t, createServer(createApp(root))));
  const state = async (): Promise<State> => (await request("state")).json();
  const { id: a } = await (
    await request("services", {
      name: "A",
      baseUrl: host + "/v1",
      key: "local-a",
      paths: { models: "/catalog/models", video: "/v1/videos" },
    })
  ).json();
  const { id: b } = await (
    await request("services", {
      name: "B",
      baseUrl: host + "/gateway",
      key: "local-b",
      paths: { video: "/other/render", text: "/chat", image: "/draw" },
    })
  ).json();
  const first = `services/${a}/models`,
    second = `services/${b}/models`;
  assert.deepEqual(await (await request(first)).json(), {
    models: ["your-video-model"],
  });
  const model = "your-video-model";
  const { id } = await (await request(first, { model, kind: "video" })).json();
  const bService = (await state()).services.find((s) => s.id === b)!;
  const rows = ["text", "image", "video"] as const;
  assert.equal(
    (
      await request(second, {
        models: rows.map((kind) => ({ ...preset(bService, kind), model })),
      })
    ).status,
    200,
  );
  const secondModels = (await state()).models.filter((m) => m.serviceId === b);
  assert.deepEqual(
    secondModels.map((m) => m.url),
    [host + "/chat", host + "/draw", host + "/other/render"],
  );
  for (const modelId of [id, secondModels[2].id]) {
    const job = await (
      await request("jobs", {
        kind: "video",
        model: modelId,
        prompt: "海上日出",
        duration: 8,
        ratio: "16:9",
      })
    ).json();
    assert.ok(job.id);
    let result: Item = job;
    for (let n = 0; n < 100 && result.status === "running"; n++) {
      await delay(20);
      result = (await state()).items.find((i) => i.id === job.id)!;
    }
    assert.equal(result.status, "done", result.error);
  }
  assert.deepEqual(
    calls.map((c) => [c.method, c.path, c.auth]),
    [
      ["GET", "/catalog/models", "Bearer local-a"],
      ["POST", "/v1/videos", "Bearer local-a"],
      ["POST", "/other/render", "Bearer local-b"],
    ],
  );
  assert.deepEqual(calls[1].body, {
    model,
    prompt: "海上日出",
    duration: 8,
    ratio: "16:9",
  });
  const restart = api(await listen(t, createServer(createApp(root))));
  assert.deepEqual(await (await restart("state")).json(), await state());
});

test("修改服务路径只更新跟随的模型，保留单独指定的请求路径、JSON 和轮询设置", async (t) => {
  const request = api(
    await listen(t, createServer(createApp(await workspace(t)))),
  );
  const baseUrl = "https://relay.test",
    name = "中转站";
  const { id } = await (await request("services", { baseUrl, name })).json();
  const route = `services/${id}/models`;
  const body = { model: "$model", seconds: "$duration", prompt: "$prompt" };
  const rows = [
    { model: "default", kind: "video" },
    { model: "json", kind: "video", body },
    {
      model: "manual",
      kind: "video",
      url: "/custom/create",
      poll: "/custom/jobs/{id}?mode=full",
      result: "output.url",
      body,
    },
    {
      model: "fixed",
      kind: "video",
      url: baseUrl + "/v1/videos/generations",
      customPath: true,
    },
  ];
  assert.equal((await request(route, { models: rows })).status, 200);
  const state = async (): Promise<State> => (await request("state")).json();
  const update = (video: string) =>
    request("services", { id, name, baseUrl, paths: { video } });
  assert.equal((await update("/v1/videos")).status, 200);
  const { models } = await state();
  assert.deepEqual(
    models.map((m) => m.url),
    [
      "/v1/videos",
      "/v1/videos",
      "/custom/create",
      "/v1/videos/generations",
    ].map((p) => baseUrl + p),
  );
  assert.deepEqual(models[0].body, {
    model: "$model",
    prompt: "$prompt",
    duration: "$duration",
    ratio: "$ratio",
  });
  assert.deepEqual(models[1].body, body);
  assert.equal(models[2].poll, baseUrl + "/custom/jobs/{id}?mode=full");
  assert.equal(models[2].result, "output.url");
  assert.equal((await update("//other.test/x")).status, 400);
  assert.equal(
    (await request(route, { ...models[2], poll: "/tasks/" })).status,
    400,
  );
  assert.deepEqual((await state()).models, models);
  assert.equal((await request(route, { ...models[2], url: "" })).status, 200);
  assert.equal((await update("")).status, 200);
  const restored = await state();
  assert.equal(restored.services[0].paths, undefined);
  assert.deepEqual(restored.models[0].body, preset(baseUrl, "video").body);
  assert.equal(restored.models[2].url, baseUrl + "/v1/videos/generations");
  assert.deepEqual(restored.models[2].body, body);
});

test("旧模型首次设置服务路径时，识别未修改的默认视频模板并升级到精简协议", async (t) => {
  const root = await workspace(t);
  const request = api(await listen(t, createServer(createApp(root))));
  const name = "旧中转",
    baseUrl = "https://old-relay.test";
  const { id: serviceId } = await (
    await request("services", { name, baseUrl })
  ).json();
  const service: ApiService = { id: serviceId, name, baseUrl };
  const template = preset(service, "video");
  const { id: modelId } = await (
    await request(`services/${serviceId}/models`, {
      ...template,
      model: "old",
      kind: "video",
    })
  ).json();
  assert.equal(
    (
      await request("services", {
        id: serviceId,
        name,
        baseUrl,
        paths: { video: "/v1/videos" },
      })
    ).status,
    200,
  );
  const state = (await (await request("state")).json()) as State;
  const model = state.models.find((m) => m.id === modelId)!;
  assert.deepEqual(
    model.body,
    preset({ ...service, paths: { video: "/v1/videos" } }, "video").body,
  );
  assert.equal(model.url, baseUrl + "/v1/videos");
  assert.equal(model.customPath, false);

  const manual = (await (
    await request(`services/${serviceId}/models`, {
      model: "custom",
      kind: "video",
      url: "/vendor/render",
      customPath: true,
      body: { model: "$model", user_prompt: "$prompt" },
      result: "result.url",
    })
  ).json()) as { id: string };
  assert.equal(
    (
      await request("services", {
        id: serviceId,
        name,
        baseUrl,
        paths: { video: "/new/default" },
      })
    ).status,
    200,
  );
  const final = ((await (await request("state")).json()) as State).models;
  assert.equal(
    final.find((m) => m.id === modelId)?.url,
    baseUrl + "/new/default",
  );
  assert.equal(
    final.find((m) => m.id === manual.id)?.url,
    baseUrl + "/vendor/render",
  );
  assert.deepEqual(final.find((m) => m.id === manual.id)?.body, {
    model: "$model",
    user_prompt: "$prompt",
  });
});

test("模型选择按服务聚合并隔离用途和搜索", () => {
  const models = [
    {
      id: "a",
      serviceId: "deep",
      name: "Flash",
      model: "deepseek-v4.1-flash",
      kind: "text" as const,
      url: "https://a/v1/chat/completions",
      body: {},
      result: "choices.0.message.content",
    },
    {
      id: "b",
      serviceId: "deep",
      name: "Vision",
      model: "deepseek-vision",
      kind: "image" as const,
      url: "https://a/v1/images/generations",
      body: {},
      result: "data.0.url",
    },
    {
      id: "c",
      serviceId: "other",
      name: "Seedance",
      model: "doubao-seedance-2.5",
      kind: "video" as const,
      url: "https://b/v1/video",
      body: {},
      result: "data.url",
    },
  ];
  const services = [
    { id: "deep", name: "DeepSeek 账号", baseUrl: "https://a" },
    { id: "other", name: "Doubao", baseUrl: "https://b" },
  ];
  const groups = serviceOptions(models, "a", "text", services);
  assert.equal(groups[1].label, "DeepSeek 账号");
  assert.equal(groups[1].options[0].label, "deepseek-v4.1-flash");
  assert.equal(groups[1].options[0].selected, true);
  const text = serviceOptions(models, "b", "text", services);
  assert.equal(
    text
      .find((g) => g.label === "DeepSeek 账号")
      ?.options.some((option) => option.label === "deepseek-vision"),
    false,
  );
  const video = serviceOptions(models, "c", "video", services, "seedance");
  assert.equal(video.find((g) => g.label === "Doubao")?.options[0].id, "c");
  const searching = serviceOptions(models, "a", "text", services, "seedance");
  assert.equal(
    searching.some((group) =>
      group.options.some((option) => option.id === "a"),
    ),
    false,
  );
  assert.equal(
    searching.some((group) => group.label === "当前选择"),
    false,
  );
});
