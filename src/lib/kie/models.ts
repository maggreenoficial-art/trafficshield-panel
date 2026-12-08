/** Catálogo Storyboard → Kie AI (preços reais em créditos Kie; 1 crédito ≈ US$ 0.005) */

export type StoryboardMediaKind = "image" | "video";

export type StoryboardModelKey =
  | "logo"
  | "image"
  | "image_hq"
  | "grok_15"
  | "seedance_15"
  | "seedance_2";

export type StoryboardModelDef = {
  key: StoryboardModelKey;
  label: string;
  kind: StoryboardMediaKind;
  /** Fallback / custo base (imagem) ou estimativa default (vídeo) */
  credits: number;
  kieModel: string;
  requiresReference: boolean;
  hasNativeAudio?: boolean;
  defaultResolution?: string;
  defaultDuration?: number;
  description?: string;
};

/**
 * Imagem — GPT Image 1.5 na PiAPI (créditos = USD / 0,005, pior caso retrato):
 * 1K = qualidade medium ≈ US$0,051 · 2K/4K = high ≈ US$0,20.
 */
export const GPT_IMAGE_2_CREDITS: Record<string, number> = {
  "1K": 11,
  "2K": 40,
  "4K": 40,
};

/**
 * Vídeo — todos os modelos rodam no Seedance 2 Fast da PiAPI (com áudio).
 * 480p US$0,048/s · 720p US$0,096/s; 1080p cai para 720p.
 * Inclui ~10% de folga para o reenvio no Less Restriction.
 */
export const SEEDANCE_2_FAST_CREDITS_PER_SEC: Record<string, number> = {
  "480p": 10.6,
  "720p": 21.2,
  "1080p": 21.2,
};

/**
 * Grok Imagine Video 1.5 — áudio nativo incluso.
 * Fonte kie.ai: I2V 480p US$0.012/s · 720p US$0.0225/s → créditos = USD / 0.005
 * 1080p: estimado ~2× 720p (API aceita 1080p; sem linha explícita no pricing público).
 */
export const GROK_15_CREDITS_PER_SEC: Record<string, number> = {
  "480p": 2.4,
  "720p": 4.5,
  "1080p": 9,
};

/**
 * Seedance 1.5 Pro COM áudio (generate_audio: true).
 * Tabela Kie-style (créditos/s): 480p=2 · 720p=4 · 1080p=8 com áudio.
 * Sem áudio seria metade — no painel áudio fica sempre ligado.
 */
export const SEEDANCE_15_AUDIO_CREDITS_PER_SEC: Record<string, number> = {
  "480p": 2,
  "720p": 4,
  "1080p": 8,
};

/**
 * Seedance 2.0 COM áudio — kie.ai lista ~US$0.057/s (≈ 11.4 créditos/s) em 720p.
 */
export const SEEDANCE_2_AUDIO_CREDITS_PER_SEC: Record<string, number> = {
  "480p": 5.7,
  "720p": 11.4,
  "1080p": 22.8,
};

export const STORYBOARD_MODELS: StoryboardModelDef[] = [
  {
    key: "logo",
    label: "Criar Logotipo",
    kind: "image",
    credits: 6,
    kieModel: "gpt-image-2-text-to-image",
    requiresReference: false,
    defaultResolution: "1K",
    description: "GPT Image 2 — fundo transparente",
  },
  {
    key: "image",
    label: "Criar imagem",
    kind: "image",
    credits: 6,
    kieModel: "gpt-image-2-text-to-image",
    requiresReference: false,
    defaultResolution: "1K",
  },
  {
    key: "image_hq",
    label: "Criar imagem (Alta qualidade)",
    kind: "image",
    credits: 10,
    kieModel: "gpt-image-2-text-to-image",
    requiresReference: false,
    defaultResolution: "2K",
  },
  {
    key: "grok_15",
    label: "Grok Imagine Video 1.5",
    kind: "video",
    credits: 170,
    kieModel: "grok-imagine-video-1-5-preview",
    requiresReference: true,
    hasNativeAudio: true,
    defaultResolution: "720p",
    defaultDuration: 8,
    description:
      "PiAPI: Seedance 2 Fast a partir do quadro aprovado · áudio · 720p ≈ 21 cr/s (8s ≈ 170 cr)",
  },
  {
    key: "seedance_15",
    label: "Seedance 1.5 Pro",
    kind: "video",
    credits: 170,
    kieModel: "bytedance/seedance-1.5-pro",
    requiresReference: true,
    hasNativeAudio: true,
    defaultResolution: "720p",
    defaultDuration: 8,
    description:
      "PiAPI: Seedance 2 Fast com quadro inicial e final · áudio · 720p ≈ 21 cr/s (8s ≈ 170 cr)",
  },
  {
    key: "seedance_2",
    label: "Seedance 2.0",
    kind: "video",
    credits: 170,
    kieModel: "bytedance/seedance-2",
    requiresReference: true,
    hasNativeAudio: true,
    defaultResolution: "720p",
    defaultDuration: 8,
    description:
      "PiAPI: Seedance 2 Fast mantendo o primeiro quadro · áudio · 720p ≈ 21 cr/s (8s ≈ 170 cr)",
  },
];

/** Compat: chaves antigas do painel → modelos novos */
const LEGACY_MODEL_MAP: Record<string, StoryboardModelKey> = {
  img2video_lq: "grok_15",
  img2video_hq: "seedance_15",
  animate: "grok_15",
  motion: "seedance_15",
};

export function resolveModelKey(key: string): StoryboardModelKey | string {
  return LEGACY_MODEL_MAP[key] ?? key;
}

export function getStoryboardModel(
  key: string
): StoryboardModelDef | undefined {
  const resolved = resolveModelKey(key);
  return STORYBOARD_MODELS.find((m) => m.key === resolved);
}

export type CreditEstimateOpts = {
  resolution?: string;
  duration?: number;
};

/** Custo estimado em créditos Kie (cobrado na conta da API). */
export function estimateKieCredits(
  modelKey: string,
  resolutionOrOpts: string | CreditEstimateOpts = "1K",
  durationArg?: number
): number {
  const model = getStoryboardModel(modelKey);
  if (!model) return 0;

  const opts: CreditEstimateOpts =
    typeof resolutionOrOpts === "string"
      ? { resolution: resolutionOrOpts, duration: durationArg }
      : resolutionOrOpts;

  if (model.kind === "image") {
    const res = opts.resolution || model.defaultResolution || "1K";
    return GPT_IMAGE_2_CREDITS[res] ?? GPT_IMAGE_2_CREDITS["1K"];
  }

  const res = opts.resolution || model.defaultResolution || "720p";
  const duration = opts.duration ?? model.defaultDuration ?? 8;
  const rate = videoCreditsPerSec(model.key, res);
  return Math.ceil(rate * duration * 100) / 100;
}

function videoCreditsPerSec(modelKey: string, resolution: string): number {
  const key = resolveModelKey(modelKey);
  const table =
    key === "grok_15" || key === "seedance_15" || key === "seedance_2"
      ? SEEDANCE_2_FAST_CREDITS_PER_SEC
      : null;
  if (!table) return 0;
  return table[resolution] ?? table["720p"] ?? 0;
}

export function formatKieCredits(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Number.isInteger(value)) return String(value);
  return value.toLocaleString("pt-BR", {
    maximumFractionDigits: 2,
  });
}

export const ASPECT_RATIOS = [
  "auto",
  "1:1",
  "3:2",
  "2:3",
  "4:3",
  "3:4",
  "4:5",
  "16:9",
  "9:16",
] as const;

/** Proporções oficiais do Grok Imagine Video 1.5 (Kie). */
export const GROK_VIDEO_ASPECT_RATIOS = [
  "auto",
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
] as const;

export const GROK_VIDEO_ASPECT_LABELS: Record<
  (typeof GROK_VIDEO_ASPECT_RATIOS)[number],
  string
> = {
  auto: "auto · da imagem",
  "1:1": "1:1 · quadrado",
  "16:9": "16:9 · horizontal",
  "9:16": "9:16 · stories",
  "4:3": "4:3 · clássico",
  "3:4": "3:4 · retrato",
  "3:2": "3:2 · foto",
  "2:3": "2:3 · vertical",
};

export function videoAspectRatiosForModel(
  modelKey: string
): readonly string[] {
  const key = resolveModelKey(modelKey);
  if (key === "grok_15") return GROK_VIDEO_ASPECT_RATIOS;
  return ["9:16", "16:9", "1:1"] as const;
}

export const IMAGE_RESOLUTIONS = ["1K", "2K", "4K"] as const;
export const VIDEO_RESOLUTIONS = ["480p", "720p", "1080p"] as const;
export const VIDEO_DURATIONS = [5, 6, 8, 10, 12] as const;
/** Durações aceitas pelo Grok Imagine Video 1.5 (1–15 s). */
export const GROK_VIDEO_DURATIONS = [4, 5, 6, 8, 10, 12, 15] as const;

export function videoDurationsForModel(modelKey: string): readonly number[] {
  const key = resolveModelKey(modelKey);
  if (key === "grok_15") return GROK_VIDEO_DURATIONS;
  return VIDEO_DURATIONS;
}

export const STORYBOARD_SELECT_CLASS =
  "sb-select w-full rounded-lg border border-white/[0.08] bg-[#151b26] px-2 py-2 text-xs text-white outline-none";
