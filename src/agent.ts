import type { Item, Kind, Params } from "../types";
import { resolutionOf } from "./catalog";

export type Mode = "agent" | "image" | "video";
export type Draft = Pick<
  Params,
  | "prompt"
  | "refs"
  | "ratio"
  | "duration"
  | "resolution"
  | "first"
  | "last"
  | "audioRef"
  | "videoRef"
  | "art"
> & { quantity: number };
export function draft(resolution = "720p"): Draft {
  return {
    prompt: "",
    refs: [],
    ratio: "16:9",
    duration: 5,
    resolution,
    quantity: 1,
  };
}
export const displayPrompt = (i: Item) => i.message || i.prompt || i.name;
const video =
  /视频|短片|动画|动图|动起来|运镜|做成片|宣传片|预告片|广告片|图生视频|文生视频|\b(video|clip|animate|animation|movie)\b/i;
const image =
  /图片|图像|照片|插画|海报|封面|头像|壁纸|效果图|漫画|配图|绘画|画作|出图|生图|幅画|张图|\b(image|photo|picture|illustration|poster|portrait)\b/i;
const generate =
  /生成|做[个一张幅条段]|做成|画[一张幅个只条出来下]|帮我画|绘制|绘一|创作|制作|设计|出[一张个幅条段]|转成|变成|来[张幅个条段一]|\b(draw|make|create|generate|render|animate)\b/i;
const revise =
  /再来|换成|改成|变成|改为|换个|再做|延长|重做|再画|重画|重新生成|调成|放大|缩小|加上|加个|去掉|换掉|换个|更亮|暗一点|亮一点|再试|再生成|换[一下]?背景|改[一下]?背景|保持.*不变|another|try again/i;
const refer =
  /这[张幅段条个]|那[张幅段条个]|刚才|上[面文一]|之前|前面|按[照此]|根据|用它|让它|基于|同样|同一|继续|照着|参考|前一|把它|that|this|previous/i;

// Route a single turn, never a chain. Questions about media and requests for
// writing should stay conversational even when they contain many visual terms.
export function intent(message: string, history: Item[] = []): Kind {
  const q = message.trim();
  if (!q) return "text";
  // A question about how to make a clip is not a request to render it.
  if (
    /怎么|如何|能做什么|支持哪些|是否支持|能否介绍|能不能生成.{0,12}吗|(?:不要|不用|别|无需)(?:再|帮我|给我)?(?:出图|制作|做|生成|绘制|画)|(?:提示词|脚本|文案|旁白|分镜|方案|介绍|建议)[。？！.!?]*$/i.test(
      q,
    )
  )
    return "text";
  if (
    !/写|解释|分析|翻译|介绍|推荐|评价|描述|比较|总结|讲解|教程|提示词|脚本|文案/.test(
      q,
    )
  ) {
    if (
      /(?:给我|来|做|生成|出|画|绘制|要|设计|制作|帮我)\s*(?:[一两二三四五六七八九十\d]+)?[张幅].{0,60}(?:图|照片|海报|画|壁纸|头像)|(?:生成|画|做|来|给我).+(?:图|画)[。！!]*$/.test(
        q,
      ) &&
      !video.test(q)
    )
      return "image";
    if (
      /^(?:帮我|给我|请|请你|麻烦|再|做|来|生成|制作|画|出|要|我想要?|\s)*[一两二三四五六七八九十\d]*[张幅]/.test(
        q,
      ) &&
      !video.test(q)
    )
      return "image";
    if (
      /^(?:帮我|给我|请|请你|麻烦|再|做|来|生成|制作|出|要|我想要?|\s)*[一两二三四五六七八九十\d]*[条段].*(?:视频|短片|动画)/.test(
        q,
      )
    )
      return "video";
    if (
      /^(?:请|帮我|给我|请帮我|麻烦)?(?:拍|制作|生成|做|来|输出|创建|合成|渲染).*(?:短视频|视频|短片|动画|宣传片|广告片|动图)/.test(
        q,
      ) &&
      !/视频.{0,8}(封面|海报|截图|配图|首帧|尾帧)/.test(q)
    )
      return "video";
    if (
      /^(?:请|帮我|给我|请帮我|麻烦)?(?:生成|创建|制作|画|设计|渲染|绘制).*(?:图|照片|封面|插画|海报|头像|壁纸|画作)/.test(
        q,
      )
    )
      return "image";
  }
  const last = history.find(
    (i) => i.status === "done" && (i.kind === "image" || i.kind === "video"),
  );
  if (
    /不要生成|先别|不用生成|别生成|不生成|只聊|不要画|不用画|别画|如何|怎么[样可才生成制作画做]|为什么|教程|多少钱|有什么|能不能.*吗|是什么|\b(how|why|explain|what is)\b/i.test(
      q,
    )
  )
    return "text";
  if (
    /(?:提示词|脚本|文案|分镜稿|故事|台词|解说词|旁白|方案|prompt)[。？！.!?]*$/i.test(
      q,
    ) ||
    /^(请|麻烦|帮我|请帮我|给我|先|你能|你可以|能否|可以|为我|\s)*(写|改写|优化|润色|解释|介绍|描述|分析|总结|翻译|推荐|讲讲|看下|评价|比较|聊聊|策划|列出|回答|编写|告诉我)|(?:写|构思|设计|优化|整理|生成).{0,14}(?:提示词|脚本|文案|旁白|台词)|\b(write|describe|summarize|translate)\b/i.test(
      q,
    )
  )
    return "text";
  if (/视频.{0,8}(封面|海报|截图|配图|首帧|尾帧)|视频转图/.test(q))
    return "image";
  if (/动起来|图生视频|文生视频|转视频|^animate\b/.test(q)) return "video";
  const action =
    generate.test(q) ||
    revise.test(q) ||
    /^(请|帮我|给我|我要|我想要?|来|做|想要|想做|需要|画|画个|绘|拍|生成|出图|导出|再|让)|[一二两三四\d]+[张幅段条]/.test(
      q,
    );
  if (!action && /[?？]|吗[。！]?$/u.test(q)) return "text";
  if (
    video.test(q) &&
    (action ||
      /^(视频|短片|动画|video)[:：\s]|(视频|短片|动画|宣传片|video)$/i.test(q))
  )
    return "video";
  if (
    (action && image.test(q)) ||
    /^(请|请你|帮我|给我|请帮我|能不能|我想|我想要|麻烦|再|为我|\s)*(画|绘制|出图|生图|draw\b)|(?:生成|做|来|出|绘制|画)(?:[一两二三四\d]+)?[张幅]|文生图|图生图|^(图片|海报|插画|image)[:：\s]|(海报|插画|壁纸|头像)$/.test(
      q,
    )
  )
    return "image";
  if (last && revise.test(q) && last.kind !== "audio") return last.kind;
  return "text";
}

function parseCount(q: string) {
  const amount = q.match(
    /(?:^|给我|我想要|需要|麻烦|请|想要)\s*([一两二三四五六七八九十]|\d+)\s*(?:张|幅|条|段)/,
  )?.[1];
  if (amount)
    return amount === "两"
      ? 2
      : /^\d+$/.test(amount)
        ? Number(amount)
        : "零一二三四五六七八九十".indexOf(amount);
  const raw = q.match(
    /(?:生成|制作|画|做|来|要|出|再|给我|^|\s)\s*([一两二三四五六七八九十]|\d+)\s*[张幅条段]/,
  )?.[1];
  return !raw
    ? 1
    : raw === "两"
      ? 2
      : Number(raw) || "零一二三四五六七八九十".indexOf(raw);
}

export function turn(
  mode: Mode,
  v: Draft,
  history: Item[],
  model: string,
  thread: string,
): Params {
  const message = v.prompt.trim(),
    agent = mode === "agent";
  const kind = agent ? intent(message, history) : mode;
  const quantity =
    kind === "text" ? 1 : agent ? parseCount(message) : v.quantity;
  if (quantity < 1 || quantity > 4)
    throw Error("每次支持生成 1–4 个结果，请调整数量");
  const params: Params = {
    kind,
    model,
    quantity,
    prompt: message,
    message,
    thread: agent ? thread : undefined,
    ratio: v.ratio,
    duration: v.duration,
    refs: [...v.refs],
    art: v.art,
    parallel: 1,
  };
  if (kind !== "text") params.resolution = resolutionOf(kind, v.resolution);
  if (kind === "video")
    Object.assign(params, {
      first: v.first,
      last: v.last,
      videoRef: v.videoRef,
      audioRef: v.audioRef,
    });
  if (!agent || kind === "text") return params;
  const ratio = message.match(/(?:16:9|9:16|1:1)/)?.[0];
  if (ratio) params.ratio = ratio;
  else if (/竖屏|竖版/.test(message)) params.ratio = "9:16";
  else if (/方形|正方/.test(message)) params.ratio = "1:1";
  const tiers = kind === "image" ? "1k|2k|4k" : "480p|720p|1080p|2k|4k";
  const resolution = message.match(new RegExp(`\\b(${tiers})\\b`, "i"))?.[1];
  if (resolution) params.resolution = resolution.toLowerCase();
  if (kind === "video") {
    const seconds = Number(message.match(/(\d+)\s*(?:秒|s\b)/i)?.[1]);
    if (seconds > 0 && seconds <= 30) params.duration = seconds;
  }
  const done = history.filter((i) => i.status === "done");
  const previous = done.find((i) => i.kind === "image" || i.kind === "video");
  const linked =
    refer.test(message) ||
    revise.test(message) ||
    /动起来|图生视频/.test(message);
  if (linked && done.length) {
    const context =
      done[0].text && !revise.test(message)
        ? done[0].text
        : previous?.prompt || done[0].text;
    if (context) params.prompt = `${context.slice(-5000)}\n${message}`;
    if (!params.refs.length && !params.first && !params.videoRef) {
      if (kind === "video" && previous?.kind === "image")
        params.first = previous.id;
      if (kind === "image" && previous?.kind === "image")
        params.refs = [previous.id];
      if (
        kind === "video" &&
        previous?.kind === "video" &&
        /这[个段条]视频|参考视频|上[一个段条]+视频/.test(message)
      )
        params.videoRef = previous.id;
    }
  }
  if (
    kind === "video" &&
    !params.first &&
    params.refs.length === 1 &&
    /动起来|首帧|图生视频|这张图/.test(message)
  )
    params.first = params.refs.shift();
  return params;
}

// The persisted store is newest first. One row per conversation or batch.
export function sections(items: Item[]) {
  const threads = new Map<
    string,
    { id: string; title: string; time: number }
  >();
  const image: Item[] = [],
    video: Item[] = [],
    text: Item[] = [];
  for (const i of items) {
    if (i.thread) {
      const entry = threads.get(i.thread);
      threads.set(i.thread, {
        id: i.thread,
        title: displayPrompt(i).replace(
          /^请将以下需求整理成可直接执行的创作说明，保留主体、风格、镜头和限制：\s*/,
          "",
        ),
        time: entry?.time ?? i.time,
      });
    }
    if (!i.prompt || !i.model) continue;
    if (i.kind === "image") image.push(i);
    if (i.kind === "video") video.push(i);
    if (i.kind === "text" && !i.thread) text.push(i);
  }
  return { threads: [...threads.values()], image, video, text };
}
export function messages(items: Item[]) {
  const batches = new Map<string, Item[]>();
  for (const i of [...items].reverse()) {
    const key = i.batch ?? i.id;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key)!.push(i);
  }
  return [...batches.values()].map((group) =>
    group.sort((a, b) => (a.slot ?? 1) - (b.slot ?? 1)),
  );
}
