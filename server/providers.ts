import { setTimeout as delay } from "node:timers/promises";

import type { Model, Input } from "../types";
import { pixelSize } from "../src/catalog.js";
const get = (obj: unknown, path: string) =>
  path
    .split(".")
    .reduce<unknown>((v, key) => (v as Record<string, unknown>)?.[key], obj);
// Whole-value placeholders preserve arrays and numbers. Missing optionals disappear.
export function fill(
  template: unknown,
  vars: Record<string, unknown>,
): unknown {
  if (Array.isArray(template))
    return template.map((v) => fill(v, vars)).filter((v) => v != null);
  if (template && typeof template === "object")
    return Object.fromEntries(
      Object.entries(template).map(([k, v]) => [k, fill(v, vars)]),
    );
  return typeof template === "string" && /^\$\w+$/.test(template)
    ? vars[template.slice(1)]
    : template;
}

export async function generate(
  model: Model,
  input: Input,
  request = fetch,
  interval = 3500,
) {
  const { prompt, first, last, refs, ratio, duration, history } = input;
  const images = [first, last, ...refs].filter(Boolean);
  const messages = [
    ...history,
    {
      role: "user",
      content: images.length
        ? [
            { type: "text", text: prompt },
            ...images.map((url) => ({ type: "image_url", image_url: { url } })),
          ]
        : prompt,
    },
  ];
  const content: unknown[] = [{ type: "text", text: prompt }];
  for (const [url, role] of [
    [first, "first_frame"],
    [last, "last_frame"],
    ...refs.map((v) => [v, "reference_image"]),
  ]) {
    if (url) content.push({ type: "image_url", image_url: { url }, role });
  }
  if (input.videoRef)
    content.push({
      type: "video_url",
      video_url: { url: input.videoRef },
      role: "reference_video",
    });
  if (input.audioRef)
    content.push({
      type: "audio_url",
      audio_url: { url: input.audioRef },
      role: "reference_audio",
    });
  const vars = {
    ...input,
    model: model.model,
    images,
    messages,
    content,
    size: pixelSize(ratio, input.resolution),
  };
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (model.key)
    headers[model.header || "Authorization"] =
      (model.prefix ?? "Bearer ") + model.key;
  async function call(url: string, body?: unknown) {
    const response = await request(url, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(240000),
      redirect: "error",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data)
      throw Error(
        `接口 ${response.status}：${data?.error?.message || data?.message || "未返回有效 JSON"}`,
      );
    return data;
  }
  let data = await call(model.url, fill(model.body, vars));
  if (model.poll) {
    const id = get(data, model.idPath || "id");
    if (id == null) throw Error("未找到异步任务 ID，请检查 ID 路径");
    const deadline = Date.now() + 20 * 60 * 1000;
    while (Date.now() < deadline) {
      await delay(interval);
      data = await call(
        model.poll.replace("{id}", encodeURIComponent(String(id))),
      );
      const status = String(
        get(data, model.statusPath || "status"),
      ).toLowerCase();
      if (
        [
          "failed",
          "error",
          "canceled",
          "cancelled",
          "expired",
          "rejected",
        ].includes(status)
      )
        throw Error(data.error?.message || data.message || "远端任务失败");
      if (
        get(data, model.result) ||
        ["succeeded", "completed", "success", "done"].includes(status)
      )
        break;
    }
  }
  const result =
    get(data, model.result) ||
    (model.kind === "image" && data.data?.[0]?.b64_json);
  if (!result || typeof result !== "string")
    throw Error("没有取得结果，请检查返回路径或远端任务状态");
  return result;
}
