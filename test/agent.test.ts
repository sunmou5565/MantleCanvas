import test from "node:test";
import assert from "node:assert/strict";
import { draft, intent, turn, sections, messages } from "../src/agent";
import type { Item } from "../types";
const previous: Item = {
  id: "cat",
  kind: "image",
  source: "demo",
  model: "demo",
  name: "小猫",
  prompt: "画一只小猫",
  thread: "a",
  time: 3,
  saved: false,
  status: "done",
};
test("口语化出图、视频请求和对话问题分开处理", () => {
  for (const q of [
    "给我一张风景图",
    "来张小猫的图",
    "画只小猫",
    "请生成两张图片，画面里是一只猫",
    "给我画一张日落海报",
  ])
    assert.equal(intent(q), "image", q);
  for (const q of [
    "这张图怎么做成视频？",
    "帮我写个视频文案",
    "这张图怎么样",
    "不用出图，分析下构图",
  ])
    assert.equal(intent(q), "text", q);
  const two = turn(
    "agent",
    { ...draft(), prompt: "给我两张风景图" },
    [],
    "demo",
    "t",
  );
  assert.equal(two.quantity, 2);
  assert.equal(two.thread, "t");
  assert.equal(two.kind, "image");
  assert.throws(
    () =>
      turn("agent", { ...draft(), prompt: "给我五张风景图" }, [], "demo", "t"),
    /1–4/,
  );
});
test("日常对话和创作咨询只请求文字，明确出图和视频直接路由", () => {
  for (const q of [
    "你好",
    "写一段视频脚本",
    "这张图怎么做成视频？",
    "介绍一下图片生成模型",
    "帮我写一个生成图片的提示词",
    "不要生成视频",
    "把视频提示词翻译成英文",
  ])
    assert.equal(intent(q), "text", q);
  for (const q of [
    "帮我生成一张图片",
    "画一只橘猫",
    "帮我设计一张视频封面",
    "生成图片，电影镜头风格",
    "给我一张风景图",
  ])
    assert.equal(intent(q), "image", q);
  for (const q of [
    "把这张图片变成视频",
    "做一个森林里缓慢推进的短视频",
    "生成视频",
    "让它动起来",
  ])
    assert.equal(intent(q), "video", q);
});
test("对话续作继承当前会话的图片，单独生成不读取聊天上下文", () => {
  const v = { ...draft(), prompt: "让它动起来，做成5秒竖屏视频" };
  const result = turn("agent", v, [previous], "videoAPI", "a");
  assert.equal(result.kind, "video");
  assert.equal(result.first, previous.id);
  assert.equal(result.ratio, "9:16");
  assert.equal(result.message, v.prompt);
  assert.equal(turn("agent", v, [], "demo", "b").first, undefined);
  assert.equal(
    turn("agent", { ...v, prompt: "生成一张新海报" }, [previous], "demo", "a")
      .refs.length,
    0,
  );
  const direct = turn("image", { ...v, quantity: 3 }, [previous], "demo", "a");
  assert.equal(direct.kind, "image");
  assert.equal(direct.thread, undefined);
  assert.equal(direct.quantity, 3);
  assert.equal(direct.first, undefined);
  assert.equal(
    turn(
      "video",
      { ...draft(), prompt: "一张图片", quantity: 2 },
      [],
      "demo",
      "b",
    ).kind,
    "video",
  );
});
test("抽屉对话按线程去重，分类包括所有批次结果，排除上传素材", () => {
  const items = [
    { ...previous, id: "v", kind: "video" as const, time: 9 },
    {
      ...previous,
      id: "upload",
      model: undefined,
      prompt: undefined,
      thread: undefined,
    },
    previous,
    { ...previous, id: "x", thread: undefined, batch: "x", slot: 1 },
    { ...previous, id: "y", thread: undefined, batch: "x", slot: 2 },
  ];
  const saved = sections(items);
  assert.deepEqual(saved.threads, [{ id: "a", title: "画一只小猫", time: 9 }]);
  assert.equal(saved.image.length, 3);
  assert.equal(saved.video.length, 1);
  assert.deepEqual(
    messages(items.slice(-2))[0].map((i) => i.id),
    ["x", "y"],
  );
});
test("图片分辨率随草稿或对话中的 1K/2K/4K 变化，旧档位回退 1K", () => {
  const v = { ...draft(), prompt: "画只小猫" };
  assert.equal(turn("image", v, [], "demo", "").resolution, "1k");
  assert.equal(
    turn("image", { ...v, resolution: "4k" }, [], "demo", "").resolution,
    "4k",
  );
  assert.equal(
    turn("agent", { ...v, prompt: "画一张2k的猫" }, [], "demo", "a").resolution,
    "2k",
  );
  assert.equal(turn("agent", v, [], "demo", "a").resolution, "1k");
  assert.equal(turn("video", v, [], "demo", "").resolution, "720p");
  assert.equal(
    turn("agent", { ...v, prompt: "做一条1080p的视频" }, [], "demo", "a")
      .resolution,
    "1080p",
  );
});
