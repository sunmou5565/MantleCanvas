import type { ApiService, Kind, Model, RequestPath } from "../types";

export const uses: Kind[] = ["text", "image", "video"];
export const usage: Record<Kind, string> = {
  text: "文字生成",
  image: "图片生成",
  video: "视频生成",
};
// Resolution tiers per output kind. Drafts and saved canvas nodes may carry a
// video tier such as 720p into an image job; those fall back to 1K.
export const resolutions: Record<Kind, readonly string[]> = {
  text: [],
  image: ["1k", "2k", "4k"],
  video: ["480p", "720p", "1080p", "2k", "4k"],
};
export function resolutionOf(kind: Kind, value?: string) {
  const tiers = resolutions[kind];
  return value && tiers.includes(value)
    ? value
    : kind === "video"
      ? "720p"
      : "1k";
}
export const resolutionScale = (resolution?: string) =>
  resolution === "4k" ? 4 : resolution === "2k" ? 2 : 1;
// OpenAI-style pixel sizes: 1K keeps the base sizes, 2K and 4K scale them.
export function pixelSize(ratio: string, resolution?: string) {
  const [w, h] =
    ratio === "1:1"
      ? [1024, 1024]
      : ratio === "16:9"
        ? [1536, 1024]
        : [1024, 1536];
  const scale = resolutionScale(resolution);
  return `${w * scale}x${h * scale}`;
}

// Store the root once, accepting both versioned bases and common full endpoints.
export function rootUrl(value: string) {
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("请填写不含密钥、查询参数或片段的 HTTP(S) 服务地址");
  const path = url.pathname
    .replace(/\/+$/, "")
    .replace(
      /\/(?:chat\/completions|images\/generations|videos?\/generations|contents\/generations\/tasks|videos|models|responses)$/i,
      "",
    )
    .replace(/(?:\/v1)+$/i, "");
  return url.origin + path;
}
export const apiBase = (root: string) =>
  /\/v\d+[\w.-]*$/i.test(root) ? root : root + "/v1";

type Service = Pick<ApiService, "baseUrl" | "paths">;
const defaultRoutes: Record<RequestPath, string> = {
  models: "/models",
  text: "/chat/completions",
  image: "/images/generations",
  video: "/videos/generations",
};

// Custom paths start at the origin, not at the automatically versioned API base.
export function resolveEndpoint(baseUrl: string, input: string) {
  const origin = new URL(baseUrl).origin;
  const value = input.trim();
  if (!value || /[\s\\#]/.test(value) || value.startsWith("//"))
    throw Error("请填写请求路径（如 /v1/videos）或同源完整地址");
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    throw Error("请求路径格式不正确");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.pathname.startsWith("//")
  )
    throw Error("请求地址必须与 API 服务同源，且不能包含账号或密码");
  // URL encodes braces in path segments; polling substitutes the ID at run time.
  return url.href.replaceAll("%7Bid%7D", "{id}");
}

export function endpointPath(baseUrl: string, value: string) {
  return resolveEndpoint(baseUrl, value).slice(new URL(baseUrl).origin.length);
}

export function serviceEndpoint(s: Service, key: RequestPath) {
  const path = s.paths?.[key];
  return path
    ? resolveEndpoint(s.baseUrl, path)
    : apiBase(s.baseUrl) + defaultRoutes[key];
}

// Old records contain only the resolved URL. Keep their non-standard routes.
export function followsService(s: Service, model: Model) {
  return !model.customPath && model.url === serviceEndpoint(s, model.kind);
}

export function guessKind(id: string): Kind {
  if (
    /seedance|sora|kling|veo[-.0-9]|video|vidu|wan[-.0-9].*2v|minimax.*(hailuo|t2v|i2v)|hailuo|runway|t2v|i2v/i.test(
      id,
    )
  )
    return "video";
  if (
    /image|dall[-.]?e|flux|midjourney|seedream|imagen|stable.diffusion|sdxl|banana|gpt-image|t2i/i.test(
      id,
    )
  )
    return "image";
  return "text";
}
export const simpleVideo = "精简视频 · /v1/videos";
export const protocols = {
  text: ["聊天补全"],
  image: ["图片生成", "多图参考"],
  video: ["通用视频 JSON", simpleVideo, "Seedance 任务", "聊天补全"],
} as const;
export function defaultProtocol(kind: Kind, url: string) {
  return kind === "video" && /(?:^|\/)v1\/videos\/?$/i.test(url.split("?")[0])
    ? simpleVideo
    : protocols[kind][0];
}
export function preset(
  service: string | Service,
  kind: Kind,
  protocol?: string,
): Model {
  const s = typeof service === "string" ? { baseUrl: service } : service,
    url = serviceEndpoint(s, kind),
    fields = { kind, name: "", model: "" };
  protocol ??= defaultProtocol(kind, url);
  if (protocol === "聊天补全")
    return {
      ...fields,
      url: serviceEndpoint(s, "text"),
      body: { model: "$model", messages: "$messages" },
      result: "choices.0.message.content",
    };
  const prompt = { model: "$model", prompt: "$prompt" };
  if (kind === "image")
    return {
      ...fields,
      url,
      body:
        protocol === "多图参考"
          ? { ...prompt, images: "$refs", ratio: "$ratio" }
          : { ...prompt, size: "$size" },
      result: "data.0.url",
    };
  if (protocol === simpleVideo)
    return {
      ...fields,
      url:
        defaultProtocol(kind, url) === simpleVideo
          ? url
          : resolveEndpoint(s.baseUrl, "/v1/videos"),
      body: { ...prompt, duration: "$duration", ratio: "$ratio" },
      result: "data.url",
    };
  if (protocol === "Seedance 任务") {
    const url = apiBase(s.baseUrl) + "/contents/generations/tasks";
    return {
      ...fields,
      url,
      poll: url + "/{id}",
      body: {
        model: "$model",
        content: "$content",
        ratio: "$ratio",
        duration: "$duration",
        resolution: "$resolution",
      },
      result: "content.video_url",
    };
  }
  return {
    ...fields,
    url,
    body: {
      ...prompt,
      first_frame: "$first",
      last_frame: "$last",
      reference_images: "$refs",
      reference_video: "$videoRef",
      reference_audio: "$audioRef",
      aspect_ratio: "$ratio",
      duration: "$duration",
      resolution: "$resolution",
      n: "$parallel",
    },
    result: "data.url",
  };
}

export function modelLabel(m: Model, services: { id: string; name: string }[]) {
  const service = services.find((s) => s.id === m.serviceId);
  return service && !m.name.startsWith(service.name)
    ? `${service.name} · ${m.name}`
    : m.name;
}

export function serviceOptions(
  models: Model[],
  value: string,
  kind: Kind,
  services: { id: string; name: string }[],
  query = "",
) {
  const matches = (text: string) =>
    text.toLowerCase().includes(query.trim().toLowerCase());
  const records = models.filter((model) => model.kind === kind);
  const groups = [
    {
      label: "本地演示",
      options: [{ id: "demo", label: "本地演示", selected: value === "demo" }],
    },
    ...services.map((service) => ({
      label: service.name,
      options: records
        .filter(
          (model) =>
            model.serviceId === service.id &&
            (matches(`${model.model} ${model.name}`) || matches(service.name)),
        )
        .map((model) => ({
          id: model.id!,
          label: model.model,
          selected: model.id === value,
        })),
    })),
  ].filter((group) =>
    group.label === "本地演示"
      ? matches(group.label)
      : group.options.length > 0 &&
        (query.trim() === "" ||
          matches(group.label) ||
          group.options.some((option) =>
            matches(`${option.label} ${option.id}`),
          )),
  );
  return groups;
}
