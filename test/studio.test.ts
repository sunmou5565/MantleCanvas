import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createApp } from "../server/app";
import { generate } from "../server/providers";
import type { Item, State } from "../types";

test("异步接口按角色发送图片、轮询并提取视频地址", async () => {
  let count = 0;
  const result = await generate(
    {
      name: "test",
      kind: "video",
      model: "m",
      url: "https://example.org/jobs",
      poll: "https://example.org/jobs/{id}",
      body: { content: "$content", seconds: "$duration" },
      result: "output.url",
    },
    {
      first: "a",
      last: "b",
      refs: ["c"],
      history: [],
      ratio: "16:9",
      duration: 3,
      prompt: "pan",
    },
    async (url, init) => {
      if (count++ === 0) {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.seconds, 3);
        assert.deepEqual(
          body.content.slice(1).map((x: { role: string }) => x.role),
          ["first_frame", "last_frame", "reference_image"],
        );
        return Response.json({ id: 42 });
      }
      assert.equal(url, "https://example.org/jobs/42");
      return Response.json(
        count === 2
          ? { status: "running" }
          : { status: "done", output: { url: "movie.mp4" } },
      );
    },
    1,
  );
  assert.equal(result, "movie.mp4");
});
test("图片 $size 由比例与分辨率换算，$resolution 原样传入模板", async () => {
  const cases: [string, string | undefined, string][] = [
    ["16:9", "1k", "1536x1024"],
    ["9:16", "2k", "2048x3072"],
    ["1:1", "4k", "4096x4096"],
    ["1:1", undefined, "1024x1024"],
  ];
  for (const [ratio, resolution, size] of cases) {
    await generate(
      {
        name: "img",
        kind: "image",
        model: "m",
        url: "https://example.org/images",
        body: {
          model: "$model",
          prompt: "$prompt",
          size: "$size",
          resolution: "$resolution",
        },
        result: "data.0.url",
      },
      { prompt: "cat", refs: [], history: [], ratio, duration: 5, resolution },
      async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.size, size);
        assert.equal(body.resolution, resolution);
        return Response.json({ data: [{ url: "cat.png" }] });
      },
    );
  }
});
test("图片分辨率只接受 1K/2K/4K，旧档位回退 1K，视频拒绝未知档位", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mantle-resolution-"));
  const server = createApp(root).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 120,
    });
  });
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}`;
  const post = (body: Record<string, unknown>) =>
    fetch(base + "/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const picked: Item = await (
    await post({ kind: "image", prompt: "test", resolution: "2k" })
  ).json();
  assert.equal(picked.resolution, "2k");
  const legacy: Item = await (
    await post({ kind: "image", prompt: "test", resolution: "720p" })
  ).json();
  assert.equal(legacy.resolution, "1k");
  assert.equal(
    (await post({ kind: "video", prompt: "test", resolution: "8k" })).status,
    400,
  );
  for (let i = 0; i < 200; i++) {
    const state: State = await (await fetch(base + "/api/state")).json();
    if (state.items.every((item) => item.status !== "running")) break;
    await delay(100);
  }
});
test("本地文图视频链路、首尾帧、文件回读与入库", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mantle-"));
  const server = createApp(root).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 120,
    });
  });
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}`;
  const state = async (): Promise<State> =>
    (await fetch(base + "/api/state")).json();
  async function job(body: object) {
    const res = await fetch(base + "/api/jobs", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(res.status, 202);
    const { id } = (await res.json()) as Item;
    for (let attempt = 0; attempt < 200; attempt++) {
      const i = (await state()).items.find((i) => i.id === id)!;
      if (i.status !== "running") {
        assert.equal(i.status, "done", i.error);
        return i;
      }
      await delay(100);
    }
    throw Error("生成超时");
  }
  const text = await job({ kind: "text", prompt: "山谷" });
  const image = await job({ kind: "image", prompt: text.text });
  const f = new FormData();
  f.append(
    "file",
    new Blob([new Uint8Array(await fs.readFile("public/art/hero.webp"))], {
      type: "image/webp",
    }),
    "hero.webp",
  );
  const last = await (
    await fetch(base + "/api/upload", { method: "POST", body: f })
  ).json();
  assert.ok(last.saved);
  const video = await job({
    kind: "video",
    first: image.id,
    last: last.id,
    prompt: "推进",
    duration: 1,
  });
  const bytes = Buffer.from(
    await (await fetch(base + "/media/" + video.id + video.ext)).arrayBuffer(),
  );
  assert.equal(bytes.toString("ascii", 4, 8), "ftyp");
  await fetch(base + "/api/items/" + video.id, {
    method: "PATCH",
    body: '{"saved":true}',
    headers: { "Content-Type": "application/json" },
  });
  assert.equal((await state()).items[0].saved, true);
});
test("提示词优化接口和文本节点素材入库", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mantle-prompt-"));
  const server = createApp(root).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 120,
    });
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const enhanced = (await (
    await fetch(base + "/api/prompt/optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "森林", kind: "image" }),
    })
  ).json()) as { prompt: string };
  assert.match(enhanced.prompt, /森林/);
  assert.match(enhanced.prompt, /构图/);
  const saved = (await (
    await fetch(base + "/api/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "可复用的分镜文本", name: "镜头笔记" }),
    })
  ).json()) as Item;
  assert.equal(saved.kind, "text");
  assert.equal(saved.saved, true);
  assert.equal(saved.text, "可复用的分镜文本");
});
test("一次提交 N 份独立产物，数量越界拒绝且不会多创建记录", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mantle-batches-"));
  const server = createApp(root).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.close();
    await fs.rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 120,
    });
  });
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}`;
  const post = (kind: string, quantity: number) =>
    fetch(base + "/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, prompt: "test", quantity, duration: 1 }),
    });
  assert.equal((await post("image", 5)).status, 400);
  assert.equal((await post("text", 2)).status, 400);
  for (const kind of ["image", "video"]) {
    const job = await (await post(kind, 2)).json();
    assert.equal(new Set(job.ids).size, 2);
    let group: Item[] = [];
    for (let i = 0; i < 200; i++) {
      const state: State = await (await fetch(base + "/api/state")).json();
      group = state.items.filter((i) => i.kind === kind);
      if (group.every((i) => i.status !== "running")) break;
      await delay(100);
    }
    assert.equal(group.length, 2);
    assert(
      group.every(
        (i) => i.status === "done" && i.batch === job.batch && !i.thread,
      ),
    );
    assert.deepEqual(
      group.map((i) => i.slot),
      [1, 2],
    );
    for (const i of group)
      assert.equal(
        (await fetch(base + "/media/" + i.id + i.ext, { method: "HEAD" }))
          .status,
        200,
      );
  }
});
