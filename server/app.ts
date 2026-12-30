import express from "express";
import type { State, Item, AssetKind } from "../types";
import { resolutionOf, resolutions } from "../src/catalog.js";
import {
  authorized,
  migrateServices,
  publicState,
  registerServices,
} from "./services.js";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID as uid } from "node:crypto";
import { generate } from "./providers.js";
import { demo, download, limit, saveMedia } from "./media.js";

const kinds = ["text", "image", "video"];
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message);
}
export function createApp(root = path.resolve("data")) {
  const app = express(),
    dir = path.join(root, "media"),
    store = path.join(root, "studio.json");
  fs.mkdirSync(dir, { recursive: true });
  const db: State = fs.existsSync(store)
    ? JSON.parse(fs.readFileSync(store, "utf8"))
    : { models: [], items: [], services: [] };
  const save = () => {
    fs.writeFileSync(store + ".tmp", JSON.stringify(db), { mode: 0o600 });
    fs.renameSync(store + ".tmp", store);
  };
  for (const item of db.items)
    if (item.status === "running") {
      item.status = "error";
      item.error = "服务已重启，请重新生成";
    }
  if (migrateServices(db)) save();
  const media = (item: Item) => path.join(dir, item.id + item.ext);
  app.use((req, res, next) => {
    if (
      !["127.0.0.1", "localhost", "[::1]"].includes(req.hostname) ||
      (req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host)
    )
      return res.sendStatus(403);
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.use("/media", express.static(dir, { index: false }));
  app.get("/api/state", (_, res) =>
    res.set("Cache-Control", "no-store").json(publicState(db)),
  );
  registerServices(app, db, save);
  const upload = multer({ limits: { fileSize: limit, files: 1 } });
  app.post("/api/upload", upload.single("file"), async (req, res) => {
    const file = req.file;
    check(file, "请选择文件");
    const kind = file.mimetype.split("/")[0] as AssetKind;
    check(
      kinds.includes(kind) || kind === "audio",
      "支持图片、视频、音频和纯文本",
    );
    const item: Item = {
      id: uid(),
      kind,
      name: Buffer.from(file.originalname, "latin1").toString("utf8"),
      time: Date.now(),
      saved: true,
      status: "done",
      source: "导入",
    };
    if (kind === "text") {
      check(
        file.size <= 64000 && file.mimetype === "text/plain",
        "仅支持 64KB 内的 txt 文本",
      );
      item.text = file.buffer.toString("utf8");
    } else
      item.ext = await saveMedia(path.join(dir, item.id), kind, file.buffer);
    db.items.unshift(item);
    save();
    res.json(item);
  });
  app.patch("/api/items/:id", (req, res) => {
    const item = db.items.find((v) => v.id === req.params.id);
    check(item?.status === "done", "素材不存在");
    item.saved = !!req.body.saved;
    save();
    res.json(item);
  });
  app.post("/api/text", (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    check(text && text.length <= 32000, "文本节点内容需为 1 至 32000 字");
    const item: Item = {
      id: uid(),
      kind: "text",
      name:
        typeof req.body?.name === "string" && req.body.name.trim()
          ? req.body.name.trim().slice(0, 64)
          : text.slice(0, 32),
      prompt: "文本节点素材",
      text,
      source: "文本节点",
      time: Date.now(),
      status: "done",
      saved: true,
    };
    db.items.unshift(item);
    save();
    res.json(item);
  });
  app.post("/api/prompt/optimize", async (req, res, next) => {
    try {
      const prompt =
        typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
      const kind = req.body?.kind;
      check(
        prompt && ["text", "image", "video"].includes(kind),
        "请先输入提示词",
      );
      const configured = db.models.find(
        (model) =>
          model.kind === "text" &&
          (!req.body?.model || model.id === req.body.model),
      );
      if (configured) {
        const optimized = await generate(authorized(db, configured), {
          prompt: `你是专业的创作提示词编辑。请只输出优化后的提示词，不要解释。\n类型：${kind}\n原始提示词：${prompt}\n要求：补全主体、场景、风格、构图、光线、镜头和约束；不要改变用户的核心意图。`,
          ratio: "16:9",
          duration: 5,
          refs: [],
          history: [],
        });
        return res.json({ prompt: optimized.trim() });
      }
      const tail =
        kind === "video"
          ? "，主体动作清晰，镜头运动连贯，节奏自然，电影级光影，保持画面主体一致"
          : kind === "image"
            ? "，主体明确，构图有层次，光线与色彩统一，细节清晰，具有专业视觉质感"
            : "。结构清晰，语气自然，重点突出，给出可直接使用的成稿";
      res.json({ prompt: prompt.replace(/[。！!]+$/, "") + tail });
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/jobs", (req, res) => {
    const {
      kind,
      prompt,
      ratio = "16:9",
      duration = 5,
      resolution: tier = "720p",
      parallel = 1,
      model = "demo",
      first,
      last,
      videoRef,
      audioRef,
      refs = [],
      thread,
      message,
      quantity = 1,
      art,
    } = req.body;
    const selected = db.models.find((m) => m.id === model && m.kind === kind);
    const config = selected ? authorized(db, selected) : undefined;
    check(model === "demo" || config, "模型不可用，请重新选择");
    check(
      kinds.includes(kind) &&
        typeof prompt === "string" &&
        prompt.trim() &&
        prompt.length <= 32000,
      "请输入 1 至 32000 字的提示词",
    );
    // Images use 1K/2K/4K; a legacy video tier in an image job falls back to 1K.
    const resolution = kind === "image" ? resolutionOf("image", tier) : tier;
    check(
      ["16:9", "9:16", "1:1"].includes(ratio) &&
        Number.isInteger(duration) &&
        duration >= 1 &&
        duration <= 30 &&
        Number.isInteger(parallel) &&
        parallel >= 1 &&
        parallel <= 4,
      "画幅或时长不支持",
    );
    check(
      kind !== "video" || resolutions.video.includes(resolution),
      "视频分辨率不支持",
    );
    check(Array.isArray(refs) && refs.length <= 8, "最多 8 张参考图");
    check(
      Number.isInteger(quantity) &&
        quantity >= 1 &&
        quantity <= (kind === "text" ? 1 : 4),
      "单次可生成 1–4 份图片或视频，文本限 1 份",
    );
    check(
      message === undefined ||
        (typeof message === "string" && message.length <= 32000),
      "消息格式错误",
    );
    check(!thread || typeof thread === "string", "对话标识错误");
    const find = (id: string, type: AssetKind = "image") => {
      const asset = db.items.find(
        (v) => v.id === id && v.status === "done" && v.kind === type,
      );
      check(asset, "素材不存在或类型不匹配，请重新选择");
      return media(asset);
    };
    check(
      kind === "video" || (!videoRef && !audioRef),
      "仅视频生成支持参考视频或音频",
    );
    if (config) {
      const body = JSON.stringify(config.body);
      for (const [input, key] of [
        [videoRef, "videoRef"],
        [audioRef, "audioRef"],
      ]) {
        check(
          !input || body.includes(`"$${key}"`) || body.includes('"$content"'),
          `当前模型模板没有引用 $${key}，请检查模型设置`,
        );
      }
    }
    const files = {
      first: first ? find(first) : null,
      last: last ? find(last) : null,
      refs: refs.map((id: string) => find(id)),
      videoRef: videoRef ? find(videoRef, "video") : null,
      audioRef: audioRef ? find(audioRef, "audio") : null,
    };
    const history =
      thread && kind === "text"
        ? db.items
            .filter(
              (i) =>
                i.thread === thread &&
                i.status === "done" &&
                (!i.slot || i.slot === 1),
            )
            .slice(0, 8)
            .reverse()
            .flatMap((i) => [
              { role: "user", content: i.message || i.prompt },
              {
                role: "assistant",
                content:
                  i.text ||
                  (i.kind === "video" ? "已生成视频。" : "已生成图片。"),
              },
            ])
        : [];
    const batch = uid();
    const jobs = Array.from({ length: quantity }, (_, index): Item => ({
      id: index === 0 ? batch : uid(),
      batch,
      slot: index + 1,
      quantity,
      message,
      kind,
      name: (message || prompt).slice(0, 32),
      prompt,
      ratio,
      duration,
      resolution,
      parallel: quantity > 1 ? 1 : parallel,
      model,
      source: config?.name || "本地演示",
      thread,
      first,
      last,
      videoRef,
      audioRef,
      refs,
      art,
      time: Date.now(),
      status: "running",
      saved: false,
    }));
    db.items.unshift(...jobs);
    save();
    res.status(202).json({ ...jobs[0], ids: jobs.map((j) => j.id) });
    async function run(item: Item) {
      const base = path.join(dir, item.id);
      if (!config) return demo(base, item, files);
      let total = 0;
      function encode(file: string | null) {
        if (!file) return undefined;
        total += fs.statSync(file).size;
        check(total < 32 * 1024 * 1024, "输入素材总大小请控制在 32 MB 内");
        const ext = path.extname(file).slice(1);
        const mime: Record<string, string> = {
          mp4: "video/mp4",
          webm: "video/webm",
          mp3: "audio/mpeg",
          wav: "audio/wav",
          ogg: "audio/ogg",
          m4a: "audio/mp4",
        };
        return `data:${mime[ext] || "image/" + ext};base64,${fs.readFileSync(file).toString("base64")}`;
      }
      const result = await generate(config, {
        prompt,
        ratio,
        duration,
        resolution,
        parallel: item.parallel,
        history,
        first: encode(files.first),
        last: encode(files.last),
        videoRef: encode(files.videoRef),
        audioRef: encode(files.audioRef),
        refs: files.refs.map((path) => encode(path)!),
      });
      if (kind === "text") return { text: result };
      return { ext: await saveMedia(base, kind, await download(result)) };
    }
    for (const item of jobs)
      run(item)
        .then((output) => Object.assign(item, output, { status: "done" }))
        .catch((err) => {
          item.status = "error";
          item.error = String(err.message)
            .replaceAll(config?.key || "\0", "***")
            .slice(0, 400);
        })
        .finally(save);
  });
  const handle: express.ErrorRequestHandler = (err, req, res, next) => {
    let message = String(err.message);
    for (const s of db.services)
      if (s.key) message = message.replaceAll(s.key, "***");
    res.status(400).json({ error: message.slice(0, 400) });
  };
  app.use(handle);
  return app;
}
