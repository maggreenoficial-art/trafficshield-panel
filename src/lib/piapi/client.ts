/**
 * Cliente PiAPI (API unificada de tarefas) — alternativa à Kie AI no storyboard.
 * Docs: https://piapi.ai/docs/overview · https://piapi.ai/docs/unified-api-schema
 * Key: só no servidor via PIAPI_API_KEY.
 *
 * O storyboard continua montando o input no formato Kie (buildKieInput);
 * aqui esse input é traduzido para o modelo PiAPI equivalente. Os taskIds
 * PiAPI são gravados com o prefixo "piapi:" para o sync/callback saberem
 * em qual provedor consultar.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseUrl } from "@/lib/supabase/env";

const PIAPI_BASE = "https://api.piapi.ai";
const ASSETS_BUCKET = "storyboard-assets";

export const PIAPI_TASK_PREFIX = "piapi:";

/** 1 crédito Kie ≈ US$ 0,005 — o painel mostra tudo nessa unidade. */
const USD_PER_KIE_CREDIT = 0.005;

export type PiapiTaskBody = {
  model: string;
  task_type: string;
  input: Record<string, unknown>;
  config?: {
    service_mode?: "public" | "private";
    webhook_config?: { endpoint: string; secret: string };
  };
};

export type PiapiTaskData = {
  task_id: string;
  model?: string;
  task_type?: string;
  status?: string;
  output?: Record<string, unknown> | null;
  error?: { code?: number; message?: string; raw_message?: string } | null;
  meta?: { usage?: { consume?: number } } | null;
  input?: Record<string, unknown>;
  config?: PiapiTaskBody["config"];
};

export function getPiapiKey(): string {
  const key = process.env.PIAPI_API_KEY?.trim();
  if (!key) throw new Error("PIAPI_API_KEY não configurada no servidor.");
  return key;
}

export function isPiapiConfigured(): boolean {
  return Boolean(process.env.PIAPI_API_KEY?.trim());
}

/**
 * Provedor do storyboard. STORYBOARD_PROVIDER=kie|piapi força um dos dois;
 * sem a variável, usa PiAPI quando PIAPI_API_KEY existir.
 */
export function storyboardProvider(): "kie" | "piapi" {
  const forced = process.env.STORYBOARD_PROVIDER?.trim().toLowerCase();
  if (forced === "kie" || forced === "piapi") return forced;
  return isPiapiConfigured() ? "piapi" : "kie";
}

export function isPiapiTaskId(taskId: string): boolean {
  return taskId.startsWith(PIAPI_TASK_PREFIX);
}

async function piapiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${PIAPI_BASE}${path}`, {
    ...init,
    headers: {
      "X-API-Key": getPiapiKey(),
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let json: { code?: number; message?: string; data?: T } & Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`PiAPI erro HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  const dataError = (json.data as { error?: { code?: number; message?: string } } | undefined)
    ?.error;
  if (!res.ok || (json.code != null && json.code !== 200)) {
    const detail =
      (dataError?.message && dataError.message.trim()) ||
      json.message ||
      `PiAPI erro HTTP ${res.status}`;
    throw new Error(`PiAPI: ${detail}`);
  }

  return (json.data ?? (json as unknown)) as T;
}

/* ------------------------------------------------------------------ */
/* Tradução Kie → PiAPI                                                */
/* ------------------------------------------------------------------ */

const NANO_BANANA_RATIOS = new Set([
  "1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "3:2", "2:3", "5:4", "4:5",
]);
const SEEDANCE_RATIOS = new Set(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]);

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function urls(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((u): u is string => typeof u === "string" && !!u);
  if (typeof v === "string" && v) return [v];
  return [];
}

function clampDuration(v: unknown, min: number, max: number, fallback: number) {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.min(max, Math.max(min, n));
}

function imageTask(input: Record<string, unknown>, refs: string[]): PiapiTaskBody {
  let prompt = str(input.prompt);
  // Nano Banana não gera PNG com alfa: pede fundo liso para recorte.
  if (input.background === "transparent") {
    prompt += "\n\nIsolated subject on a plain solid white background, no shadows, nothing else in the frame.";
  }
  const out: Record<string, unknown> = {
    prompt,
    resolution: ["1K", "2K", "4K"].includes(str(input.resolution))
      ? str(input.resolution)
      : "1K",
    output_format: "png",
  };
  const ratio = str(input.aspect_ratio);
  if (NANO_BANANA_RATIOS.has(ratio)) out.aspect_ratio = ratio;
  else if (!refs.length) out.aspect_ratio = "1:1";
  if (refs.length) out.image_urls = refs.slice(0, 14);

  return {
    model: "gemini",
    task_type: piapiImageModel(),
    input: out,
  };
}

/** Modelo de imagem: gpt-image-1.5 (padrão) ou um nano-banana-* da Gemini. */
export function piapiImageModel(): string {
  return (
    process.env.PIAPI_IMAGE_MODEL?.trim() ||
    process.env.PIAPI_IMAGE_TASK_TYPE?.trim() ||
    "gpt-image-1.5"
  );
}

function isGptImageModel(model: string) {
  return model.startsWith("gpt-image");
}

const PORTRAIT = new Set(["9:16", "2:3", "3:4", "4:5"]);
const LANDSCAPE = new Set(["16:9", "3:2", "4:3", "5:4", "21:9"]);

export type GptImageRequest = {
  model: string;
  prompt: string;
  size: string;
  quality: string;
  transparent: boolean;
  refs: string[];
};

/** Traduz o input Kie (gpt-image-2) para o GPT Image da PiAPI. */
export function kieToGptImage(
  kieModel: string,
  input: Record<string, unknown>
): GptImageRequest {
  const ratio = str(input.aspect_ratio);
  const res = str(input.resolution);
  return {
    model: piapiImageModel(),
    prompt: str(input.prompt),
    size: PORTRAIT.has(ratio) ? "1024x1536" : LANDSCAPE.has(ratio) ? "1536x1024" : "1024x1024",
    quality: res === "2K" || res === "4K" ? "high" : "medium",
    transparent: input.background === "transparent",
    refs: kieModel === "gpt-image-2-image-to-image" ? urls(input.input_urls).slice(0, 16) : [],
  };
}

async function downloadRef(url: string, index: number): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Não foi possível baixar a referência ${index + 1} (HTTP ${res.status}).`);
  const type = res.headers.get("content-type")?.split(";")[0] || "image/png";
  const ext = type.includes("jpeg") || type.includes("jpg") ? "jpg" : type.includes("webp") ? "webp" : "png";
  return new File([await res.arrayBuffer()], `ref-${index + 1}.${ext}`, { type });
}

async function submitGptImage(req: GptImageRequest, withBackground: boolean): Promise<string> {
  const headers: Record<string, string> = { "X-API-KEY": getPiapiKey(), Accept: "application/json" };
  let res: Response;
  if (req.refs.length) {
    const form = new FormData();
    form.set("model", req.model);
    form.set("prompt", req.prompt);
    form.set("n", "1");
    form.set("size", req.size);
    form.set("quality", req.quality);
    form.set("output_format", "png");
    if (withBackground) form.set("background", "transparent");
    const files = await Promise.all(req.refs.map(downloadRef));
    const field = files.length > 1 ? "image[]" : "image";
    for (const file of files) form.append(field, file);
    res = await fetch(`${PIAPI_BASE}/api/v1/images/edits/async`, { method: "POST", headers, body: form });
  } else {
    res = await fetch(`${PIAPI_BASE}/api/v1/images/generations/async`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: req.model,
        prompt: req.prompt,
        n: 1,
        size: req.size,
        quality: req.quality,
        output_format: "png",
        ...(withBackground ? { background: "transparent" } : {}),
      }),
    });
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`PiAPI GPT Image HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = (json.data && typeof json.data === "object" ? json.data : json) as Record<string, unknown>;
  const taskId = str(data.task_id);
  if (!res.ok || !taskId) {
    const err = json.error as { message?: string } | undefined;
    throw new Error(`PiAPI GPT Image: ${err?.message || str(json.message) || text.slice(0, 200) || `HTTP ${res.status}`}`);
  }
  return taskId;
}

async function createGptImageTask(req: GptImageRequest): Promise<string> {
  if (!req.transparent) return submitGptImage(req, false);
  try {
    return await submitGptImage(req, true);
  } catch {
    // Se a PiAPI recusar "background", pede fundo liso no prompt.
    return submitGptImage(
      {
        ...req,
        prompt: `${req.prompt}\n\nIsolated subject on a plain solid white background, no shadows, nothing else in the frame.`,
      },
      false
    );
  }
}

function seedanceTask(opts: {
  taskType: string;
  prompt: string;
  frames: string[];
  aspectRatio: string;
  resolution: string;
  duration: unknown;
}): PiapiTaskBody {
  const { taskType, prompt, frames, aspectRatio, duration } = opts;
  if (!frames.length) throw new Error("Seedance (PiAPI) precisa de ao menos 1 imagem de quadro inicial.");
  const allowsFullHd = taskType === "seedance-2";
  const resolution =
    opts.resolution === "1080p" && allowsFullHd
      ? "1080p"
      : opts.resolution === "480p"
        ? "480p"
        : "720p";
  return {
    model: "seedance",
    task_type: taskType,
    input: {
      prompt: prompt.slice(0, 4000),
      mode: "first_last_frames",
      image_urls: frames.slice(0, 2),
      aspect_ratio:
        aspectRatio === "auto" || SEEDANCE_RATIOS.has(aspectRatio) ? aspectRatio || "auto" : "auto",
      resolution,
      duration: clampDuration(duration, 4, 15, 8),
      audio: true,
    },
  };
}

/** Converte o modelo + input da Kie no corpo da tarefa equivalente na PiAPI. */
export function kieToPiapiTask(
  kieModel: string,
  input: Record<string, unknown>
): PiapiTaskBody {
  const videoFast = process.env.PIAPI_VIDEO_FAST_TASK_TYPE?.trim() || "seedance-2-fast";

  switch (kieModel) {
    case "gpt-image-2-text-to-image":
      return imageTask(input, []);
    case "gpt-image-2-image-to-image":
      return imageTask(input, urls(input.input_urls));

    // Grok não existe na PiAPI → Seedance 2 Fast a partir do quadro aprovado.
    case "grok-imagine-video-1-5-preview":
      return seedanceTask({
        taskType: videoFast,
        prompt: str(input.prompt),
        frames: urls(input.image_urls).slice(0, 1),
        aspectRatio: str(input.aspect_ratio),
        resolution: str(input.resolution),
        duration: input.duration,
      });

    // Seedance 1.5 Pro (quadro inicial + final opcional) → Seedance 2 Fast.
    case "bytedance/seedance-1.5-pro":
      return seedanceTask({
        taskType: videoFast,
        prompt: str(input.prompt),
        frames: urls(input.input_urls).slice(0, 2),
        aspectRatio: str(input.aspect_ratio),
        resolution: str(input.resolution),
        duration: input.duration,
      });

    // Seedance 2.0 → Seedance 2 Fast (melhor custo), mantendo o primeiro quadro.
    case "bytedance/seedance-2":
      return seedanceTask({
        taskType: videoFast,
        prompt: str(input.prompt),
        frames: urls(input.first_frame_url || urls(input.reference_image_urls)[0]),
        aspectRatio: str(input.aspect_ratio),
        resolution: str(input.resolution),
        duration: input.duration,
      });

    default:
      throw new Error(`Modelo sem equivalente na PiAPI: ${kieModel}`);
  }
}

/* ------------------------------------------------------------------ */
/* Tarefas                                                             */
/* ------------------------------------------------------------------ */

const LESS_RESTRICTION = "-less-restriction";

/** Seedance com filtro de conteúdo padrão que tem versão Less Restriction. */
export function lessRestrictionTaskType(model: string | undefined, taskType: string | undefined) {
  if (model !== "seedance" || !taskType || taskType.endsWith(LESS_RESTRICTION)) return null;
  if (!/^seedance-2(-fast|-mini)?$/.test(taskType)) return null;
  return `${taskType}${LESS_RESTRICTION}`;
}

/** Mensagem típica de recusa por filtro de conteúdo/moderação. */
export function looksLikeContentBlock(message: string) {
  return /sensitive|moderat|policy|nsfw|inappropriate|violat|safety|restrict|prohibit|not allowed|real (person|human)|celebrit|face|portrait|risk|审核|敏感|违规/i.test(
    message
  );
}

/** Endpoint do webhook PiAPI: reaproveita a URL do callback Kie (token na query). */
function webhookConfig(callBackUrl?: string) {
  if (!callBackUrl) return undefined;
  return { endpoint: callBackUrl, secret: "" };
}

export async function createPiapiTask(opts: {
  kieModel: string;
  input: Record<string, unknown>;
  callBackUrl?: string;
}): Promise<{ taskId: string }> {
  if (opts.kieModel.startsWith("gpt-image-2") && isGptImageModel(piapiImageModel())) {
    const taskId = await createGptImageTask(kieToGptImage(opts.kieModel, opts.input));
    return { taskId: `${PIAPI_TASK_PREFIX}${taskId}` };
  }
  const body = kieToPiapiTask(opts.kieModel, opts.input);
  const webhook = webhookConfig(opts.callBackUrl);
  body.config = { service_mode: "public", ...(webhook ? { webhook_config: webhook } : {}) };

  return { taskId: await submitUnifiedTask(body) };
}

async function submitUnifiedTask(body: PiapiTaskBody): Promise<string> {
  let data: PiapiTaskData;
  try {
    data = await piapiFetch<PiapiTaskData>("/api/v1/task", {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (err) {
    const fallback = lessRestrictionTaskType(body.model, body.task_type);
    const message = err instanceof Error ? err.message : "";
    if (!fallback || !looksLikeContentBlock(message)) throw err;
    data = await piapiFetch<PiapiTaskData>("/api/v1/task", {
      method: "POST",
      body: JSON.stringify({ ...body, task_type: fallback }),
    });
  }
  if (!data?.task_id) throw new Error("PiAPI não devolveu task_id.");
  return `${PIAPI_TASK_PREFIX}${data.task_id}`;
}

/**
 * Se a tarefa Seedance falhou por filtro de conteúdo, reenvia o mesmo input
 * na versão Less Restriction e devolve o novo taskId (uma vez só).
 */
async function retryLessRestriction(data: PiapiTaskData, failMsg: string): Promise<string | null> {
  const fallback = lessRestrictionTaskType(data.model, data.task_type);
  if (!fallback || !data.input || !looksLikeContentBlock(failMsg)) return null;
  const config = data.config?.webhook_config?.endpoint
    ? { service_mode: "public" as const, webhook_config: data.config.webhook_config }
    : { service_mode: "public" as const };
  return submitUnifiedTask({ model: "seedance", task_type: fallback, input: data.input, config });
}

export type PiapiTaskState = "waiting" | "queuing" | "generating" | "success" | "fail";

export function piapiState(status: string | undefined): PiapiTaskState {
  switch ((status ?? "").toLowerCase()) {
    case "completed":
      return "success";
    case "failed":
      return "fail";
    case "processing":
      return "generating";
    case "pending":
    case "staged":
      return "queuing";
    default:
      return "waiting";
  }
}

/** Extrai as URLs de resultado de qualquer formato de output PiAPI. */
export function piapiResultUrls(output: Record<string, unknown> | null | undefined): string[] {
  if (!output) return [];
  const found = [
    ...urls(output.image_urls),
    ...urls(output.image_url),
    ...urls(output.video),
    ...urls(output.video_url),
    ...urls(output.video_urls),
  ];
  return [...new Set(found.filter((u) => /^https?:\/\//.test(u)))];
}

export async function getPiapiTaskInfo(taskId: string) {
  const rawId = taskId.startsWith(PIAPI_TASK_PREFIX)
    ? taskId.slice(PIAPI_TASK_PREFIX.length)
    : taskId;
  const data = await piapiFetch<PiapiTaskData>(`/api/v1/task/${encodeURIComponent(rawId)}`);
  let state = piapiState(data.status);
  let resultUrls = piapiResultUrls(data.output);
  let failMsg = data.error?.message || data.error?.raw_message || openAiErrorMessage(data.output);
  if (state === "success" && !resultUrls.length) {
    resultUrls = await storeOpenAiImages(rawId, data.output);
  }
  if (state === "success" && !resultUrls.length) {
    state = "fail";
    failMsg = failMsg || "PiAPI concluiu a tarefa sem URL de resultado.";
  }
  let replacementTaskId: string | undefined;
  if (state === "fail") {
    const retried = await retryLessRestriction(data, failMsg).catch(() => null);
    if (retried) {
      replacementTaskId = retried;
      state = "queuing";
    }
  }
  return {
    replacementTaskId,
    taskId,
    model: [data.model, data.task_type].filter(Boolean).join("/"),
    state,
    resultUrls,
    failMsg,
  };
}

type OpenAiImageOutput = {
  data?: { url?: string; b64_json?: string }[];
  error_body?: { error?: { message?: string } };
};

function openAiErrorMessage(output: Record<string, unknown> | null | undefined): string {
  return (output as OpenAiImageOutput | null | undefined)?.error_body?.error?.message ?? "";
}

/**
 * GPT Image devolve output.data[] no formato OpenAI (url ou b64_json).
 * Base64 expira em 60 min na PiAPI, então é salvo no storage do painel.
 */
async function storeOpenAiImages(
  rawId: string,
  output: Record<string, unknown> | null | undefined
): Promise<string[]> {
  const items = (output as OpenAiImageOutput | null | undefined)?.data ?? [];
  const out: string[] = [];
  for (const [index, item] of items.entries()) {
    if (item.url && /^https?:\/\//.test(item.url)) {
      out.push(item.url);
      continue;
    }
    if (!item.b64_json) continue;
    const png = Buffer.from(item.b64_json.replace(/^data:[^,]+,/, ""), "base64");
    const path = `piapi/${rawId}-${index}.png`;
    const { error } = await createAdminClient()
      .storage.from(ASSETS_BUCKET)
      .upload(path, png, { contentType: "image/png", upsert: true });
    if (error) throw new Error(`Falha ao salvar imagem da PiAPI: ${error.message}`);
    out.push(`${getSupabaseUrl().replace(/\/$/, "")}/storage/v1/object/public/${ASSETS_BUCKET}/${path}`);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Saldo                                                               */
/* ------------------------------------------------------------------ */

function findUsd(obj: unknown, depth = 0): number | null {
  if (!obj || typeof obj !== "object" || depth > 3) return null;
  const rec = obj as Record<string, unknown>;
  for (const key of ["equivalent_in_usd", "balance_usd", "usd", "balance"]) {
    const v = rec[key];
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    if (Number.isFinite(n)) return n;
  }
  for (const v of Object.values(rec)) {
    const n = findUsd(v, depth + 1);
    if (n != null) return n;
  }
  return null;
}

/** Saldo PiAPI convertido para a unidade "créditos Kie" usada no painel. */
export async function getPiapiAccountCredits(): Promise<number> {
  const data = await piapiFetch<unknown>("/account/info");
  const usd = findUsd(data);
  if (usd == null) throw new Error("Não foi possível ler o saldo da PiAPI (/account/info).");
  return Math.floor((usd / USD_PER_KIE_CREDIT) * 100) / 100;
}
