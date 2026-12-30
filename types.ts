export type Kind = "text" | "image" | "video";
export type AssetKind = Kind | "audio";
export type Params = {
  kind: Kind;
  prompt: string;
  model: string;
  ratio: string;
  duration: number;
  refs: string[];
  first?: string;
  last?: string;
  videoRef?: string;
  audioRef?: string;
  resolution?: string;
  parallel?: number;
  thread?: string;
  message?: string;
  batch?: string;
  slot?: number;
  quantity?: number;
  art?: string;
};
export type Item = Omit<Partial<Params>, "kind"> & {
  kind: AssetKind;
  id: string;
  name: string;
  source: string;
  time: number;
  saved: boolean;
  status: "running" | "done" | "error";
  text?: string;
  ext?: string;
  error?: string;
};
export type Model = {
  id?: string;
  serviceId?: string;
  name: string;
  kind: Kind;
  model: string;
  url: string;
  customPath?: boolean;
  key?: string;
  hasKey?: boolean;
  clearKey?: boolean;
  header?: string;
  prefix?: string;
  body: Record<string, unknown>;
  result: string;
  poll?: string;
  idPath?: string;
  statusPath?: string;
};
export type RequestPath = Kind | "models";
export type ApiService = {
  id: string;
  name: string;
  baseUrl: string;
  paths?: Partial<Record<RequestPath, string>>;
  key?: string;
  hasKey?: boolean;
  keyHint?: string;
  clearKey?: boolean;
  header?: string;
  prefix?: string;
};
export type State = {
  models: (Model & { id: string })[];
  items: Item[];
  services: ApiService[];
};
export type Input = Pick<
  Params,
  | "prompt"
  | "ratio"
  | "duration"
  | "first"
  | "last"
  | "refs"
  | "videoRef"
  | "audioRef"
  | "resolution"
  | "parallel"
> & { history: { role: string; content?: string }[] };
