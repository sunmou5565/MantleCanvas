import sharp from "sharp";
import type { Item, AssetKind } from "../types";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import { resolutionScale } from "../src/catalog.js";

// Avoid leaving libvips file handles open across requests on Windows.
sharp.cache(false);
export const limit = 150 * 1024 * 1024;
export async function download(result: string) {
  if (!/^https?:\/\//i.test(result))
    return Buffer.from(result.replace(/^data:.*?;base64,/, ""), "base64");
  const res = await fetch(result, { signal: AbortSignal.timeout(180000) });
  if (!res.ok || !res.body) throw Error(`下载生成结果失败：HTTP ${res.status}`);
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    if ((total += chunk.length) > limit) throw Error("远端文件超过 150 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function saveMedia(base: string, kind: AssetKind, bytes: Buffer) {
  if (!bytes.length || bytes.length > limit)
    throw Error("无效文件或文件超过 150 MB");
  if (kind === "audio") {
    const head = bytes.subarray(0, 12).toString("latin1");
    const ext =
      head.startsWith("RIFF") && head.endsWith("WAVE")
        ? ".wav"
        : head.startsWith("OggS")
          ? ".ogg"
          : head.slice(4, 8) === "ftyp"
            ? ".m4a"
            : head.startsWith("ID3") ||
                (bytes[0] === 255 && (bytes[1] & 224) === 224)
              ? ".mp3"
              : null;
    if (!ext) throw Error("请上传 MP3、WAV、OGG 或 M4A 音频");
    await fs.writeFile(base + ext, bytes);
    return ext;
  }
  if (kind === "image") {
    const meta = await sharp(bytes).metadata();
    if (!["png", "jpeg", "webp", "gif", "heif"].includes(meta.format))
      throw Error("不支持的图像格式");
    if (meta.format === "heif") {
      await sharp(bytes)
        .webp()
        .toFile(base + ".webp");
      return ".webp";
    }
    const ext = "." + meta.format;
    await fs.writeFile(base + ext, bytes);
    return ext;
  }
  const ext =
    bytes.toString("ascii", 4, 8) === "ftyp"
      ? ".mp4"
      : bytes.readUInt32BE(0) === 0x1a45dfa3
        ? ".webm"
        : null;
  if (!ext) throw Error("仅支持 MP4 / WebM 视频");
  await fs.writeFile(base + ext, bytes);
  return ext;
}

export async function demo(
  base: string,
  input: Item,
  files: { first: string | null; last: string | null; refs: string[] },
) {
  const { kind, prompt = "", ratio, duration = 5, resolution, art } = input;
  if (kind === "text")
    return {
      text: `${prompt}\n\n远景建立空间，柔和的侧光勾勒主体。镜头缓慢向前推进，前景轻轻掠过；最后停留在细节特写，浅景深、自然光、细腻胶片质感。`,
    };
  const fallback = /海|浪/.test(prompt)
    ? "wave"
    : /城|夜/.test(prompt)
      ? "city"
      : /人|肖像/.test(prompt)
        ? "girl"
        : /沙/.test(prompt)
          ? "dune"
          : "mist";
  const source =
    files.first ||
    files.refs[0] ||
    `public/art/${art && /^[a-z]+$/.test(art) ? art : fallback}.webp`;
  const [bw, bh] =
    ratio === "16:9"
      ? [1280, 720]
      : ratio === "9:16"
        ? [720, 1280]
        : [960, 960];
  const scale = kind === "image" ? resolutionScale(resolution) : 1,
    w = bw * scale,
    h = bh * scale;
  const frame = (path: string) =>
    sharp(path)
      .rotate()
      .resize(w, h)
      .modulate({ saturation: 1.12 })
      .jpeg({ quality: 92 });
  if (kind === "image") {
    await frame(source).toFile(base + ".jpeg");
    return { ext: ".jpeg" };
  }
  const n = duration * 24,
    inputs = [],
    filters = [];
  const paths = files.last ? [source, files.last] : [source];
  const video =
    "videoRef" in files && typeof files.videoRef === "string"
      ? files.videoRef
      : null;
  const audio =
    "audioRef" in files && typeof files.audioRef === "string"
      ? files.audioRef
      : null;
  try {
    for (const [i, path] of paths.entries()) {
      if (i === 0 && video && !files.first) {
        inputs.push("-stream_loop", "-1", "-i", video);
        filters.push(
          `[0:v]fps=24,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,format=yuv420p,trim=end_frame=${n},setpts=PTS-STARTPTS[v0]`,
        );
        continue;
      }
      const file = base + i + ".jpg";
      await frame(path).toFile(file);
      inputs.push("-i", file);
      filters.push(
        `[${i}:v]scale=2400:-1,zoompan=z='${i ? `1.09-on*0.09/${n - 1}` : `1+on*0.09/${n - 1}`}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=${n}:s=${w}x${h}:fps=24,format=yuv420p[v${i}]`,
      );
    }
    if (paths.length === 2)
      filters.push(
        `[v0][v1]blend=all_expr='A*(1-T/${duration})+B*T/${duration}'[out]`,
      );
    const { stdout } = await promisify(execFile)(
      ffmpeg.path,
      [
        "-loglevel",
        "error",
        ...inputs,
        ...(audio ? ["-i", audio] : []),
        "-filter_complex",
        filters.join(";"),
        "-map",
        paths.length === 2 ? "[out]" : "[v0]",
        ...(audio
          ? [
              "-map",
              `${paths.length}:a:0`,
              "-c:a",
              "aac",
              "-t",
              String(duration),
            ]
          : []),
        "-frames:v",
        String(n),
        "-c:v",
        "libx264",
        "-threads",
        "3",
        "-preset",
        "veryfast",
        "-movflags",
        "+frag_keyframe+empty_moov+default_base_moof",
        "-f",
        "mp4",
        "pipe:1",
      ],
      {
        timeout: 120000,
        windowsHide: true,
        encoding: "buffer",
        maxBuffer: limit,
      },
    );
    await fs.writeFile(base + ".mp4", stdout);
    return { ext: ".mp4" };
  } catch (err) {
    const e = err as Error & { stderr?: string };
    throw Error(e.stderr || e.message);
  } finally {
    await Promise.all(
      paths.map((_, i) => fs.rm(base + i + ".jpg", { force: true })),
    );
  }
}
