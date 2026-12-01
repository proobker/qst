import { getDefaultLocalModelId } from "@/lib/env";
import { QuestDefinition } from "@/lib/types";
import type { WorkerResponse } from "@/workers/local-ai.worker";

export type QuestContext = {
  hobbies: string[];
  location: { latitude: number | null; longitude: number | null };
  level: number;
  previousQuestTitles: string[];
  completedQuests?: string[];
  rejectedQuests?: string[];
};

export type GenerateQuestResult = {
  ok: true;
  quests: QuestDefinition[];
  model: string;
  offline: boolean;
};

export type LocalAiState = {
  status: "idle" | "downloading" | "loading" | "ready" | "error";
  modelId: string;
  device: string | null;
  progress: number;
  statusText: string;
  error: string | null;
};

const MAX_HOBBIES_IN_PROMPT = 5;
const QUEST_BATCH_SIZE = 3;

let worker: Worker | null = null;
const pendingRequests = new Map<string, { resolve: (text: string) => void; reject: (err: Error) => void }>();
const listeners = new Set<(state: LocalAiState) => void>();

let aiState: LocalAiState = {
  status: "idle",
  modelId: getDefaultLocalModelId(),
  device: null,
  progress: 0,
  statusText: "Instant local engine active (download on-device LLM anytime)",
  error: null,
};

function notifyListeners() {
  for (const listener of listeners) {
    listener({ ...aiState });
  }
}

export function getLocalAiState(): LocalAiState {
  return { ...aiState };
}

export function subscribeLocalAiState(listener: (state: LocalAiState) => void): () => void {
  listeners.add(listener);
  listener({ ...aiState });
  return () => {
    listeners.delete(listener);
  };
}

function ensureWorker(): Worker | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (worker) {
    return worker;
  }

  worker = new Worker(new URL("../workers/local-ai.worker.ts", import.meta.url), {
    type: "module",
  });

  worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    if (msg.type === "progress") {
      const pct = typeof msg.progress === "number" ? Math.round(msg.progress) : aiState.progress;
      aiState = {
        ...aiState,
        status: msg.status === "download" || msg.status === "progress" ? "downloading" : "loading",
        progress: Math.min(100, Math.max(0, pct)),
        statusText: msg.file ? `Loading ${msg.file} (${pct}%)` : `Loading local AI (${pct}%)`,
        error: null,
      };
      notifyListeners();
      return;
    }

    if (msg.type === "ready") {
      aiState = {
        ...aiState,
        status: "ready",
        modelId: msg.modelId,
        device: msg.device,
        progress: 100,
        statusText: `On-device AI ready (${msg.device.toUpperCase()})`,
        error: null,
      };
      notifyListeners();
      return;
    }

    if (msg.type === "result") {
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        pendingRequests.delete(msg.id);
        pending.resolve(msg.text);
      }
      return;
    }

    if (msg.type === "error") {
      if (msg.id) {
        const pending = pendingRequests.get(msg.id);
        if (pending) {
          pendingRequests.delete(msg.id);
          pending.reject(new Error(msg.error));
          return;
        }
      }
      aiState = {
        ...aiState,
        status: "error",
        statusText: "Using instant local quest engine",
        error: msg.error,
      };
      notifyListeners();
    }
  });

  return worker;
}

export function loadLocalAiModel(modelId = getDefaultLocalModelId()): void {
  const w = ensureWorker();
  if (!w) {
    return;
  }
  if (aiState.status === "ready" && aiState.modelId === modelId) {
    return;
  }
  if (aiState.status === "downloading" || aiState.status === "loading") {
    return;
  }
  aiState = {
    ...aiState,
    status: "downloading",
    modelId,
    progress: 0,
    statusText: "Initializing local AI runtime...",
    error: null,
  };
  notifyListeners();
  w.postMessage({ id: crypto.randomUUID(), type: "load", modelId });
}

async function runWorkerPrompt(prompt: string, timeoutMs = 15000): Promise<string> {
  const w = ensureWorker();
  if (!w || aiState.status !== "ready") {
    throw new Error("Local AI model not ready");
  }

  const id = crypto.randomUUID();
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error("Local AI generation timed out"));
    }, timeoutMs);

    pendingRequests.set(id, {
      resolve: (text) => {
        clearTimeout(timer);
        resolve(text);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    w.postMessage({ id, type: "generate", prompt, maxNewTokens: 320, temperature: 0.75 });
  });
}

function clampDifficulty(level: number): QuestDefinition["difficulty"] {
  if (level <= 2) return "easy";
  if (level <= 4) return "medium";
  return "hard";
}

function pickHobbiesForPrompt(hobbies: string[], rotateIndex: number): string[] {
  const unique = [...new Set(hobbies.filter(Boolean))];
  if (unique.length <= MAX_HOBBIES_IN_PROMPT) {
    return unique;
  }
  const offset = rotateIndex % unique.length;
  const rotated = [...unique.slice(offset), ...unique.slice(0, offset)];
  return rotated.slice(0, MAX_HOBBIES_IN_PROMPT);
}

function tryParseJson(raw: string): unknown | null {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractJson(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const direct = tryParseJson(trimmed);
  if (direct !== null) return direct;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  if (fenced) {
    const fencedParsed = tryParseJson(fenced.trim());
    if (fencedParsed !== null) return fencedParsed;
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return tryParseJson(trimmed.slice(start, end + 1));
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeQuest(input: Record<string, unknown>, context: QuestContext): QuestDefinition | null {
  const title = asTrimmedString(input.title);
  const description = asTrimmedString(input.description);
  if (!title || !description) return null;

  const difficultyInput = asTrimmedString(input.difficulty);
  const difficulty = difficultyInput ?? clampDifficulty(context.level);
  const safeDifficulty: QuestDefinition["difficulty"] =
    difficulty === "hard" || difficulty === "medium" || difficulty === "easy" ? difficulty : "easy";

  const baseXp = safeDifficulty === "easy" ? 80 : safeDifficulty === "medium" ? 130 : 220;
  const rawXp = Number(input.xp_reward);
  const xpReward = Number.isFinite(rawXp) ? Math.max(20, Math.min(500, rawXp)) : baseXp;
  const hobbies = pickHobbiesForPrompt(context.hobbies, context.rejectedQuests?.length ?? 0);

  return {
    title,
    description,
    difficulty: safeDifficulty,
    xp_reward: xpReward,
    badge_reward: asTrimmedString(input.badge_reward),
    estimated_time: asTrimmedString(input.estimated_time) || "30 min",
    category: asTrimmedString(input.category) || hobbies[0] || "General",
  };
}

function dedupeQuestsByTitle(quests: QuestDefinition[]): QuestDefinition[] {
  const seen = new Set<string>();
  return quests.filter((quest) => {
    const key = quest.title.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type ProceduralTemplate = {
  titlePattern: (hobby: string, variant: string) => string;
  descPattern: (hobby: string, locHint: string, variant: string) => string;
  difficulty: QuestDefinition["difficulty"];
  xp: number;
  time: string;
  badge: string;
};

const PROCEDURAL_TEMPLATES: ProceduralTemplate[] = [
  {
    titlePattern: (h, v) => `${h}: ${v} Field Study`,
    descPattern: (h, loc, v) =>
      `Step outside ${loc} and spend 25 minutes practicing ${h} with a focus on ${v}. Capture one clear photo showing your setup or finished moment.`,
    difficulty: "easy",
    xp: 90,
    time: "25 min",
    badge: "Field Explorer",
  },
  {
    titlePattern: (h, v) => `3-Shot ${h} Story (${v})`,
    descPattern: (h, loc, v) =>
      `Create a mini visual story around ${h} (${v}) ${loc}. Plan it, execute it in one session, and photograph the highlight as proof.`,
    difficulty: "medium",
    xp: 140,
    time: "40 min",
    badge: "Storycrafter",
  },
  {
    titlePattern: (h, v) => `${h} Speedrun: ${v}`,
    descPattern: (h, _loc, v) =>
      `Set a 20-minute timer and challenge yourself on a ${h} sprint focused on ${v}. No overthinking—ship a tangible result before the timer ends.`,
    difficulty: "easy",
    xp: 85,
    time: "20 min",
    badge: "Quickdraw",
  },
  {
    titlePattern: (h, v) => `Mastery Trial: ${h} & ${v}`,
    descPattern: (h, loc, v) =>
      `Push past your comfort zone in ${h} by combining it with ${v} ${loc}. Document the toughest step and share your proof for party verification.`,
    difficulty: "hard",
    xp: 220,
    time: "60 min",
    badge: "Trial Conqueror",
  },
  {
    titlePattern: (h, v) => `Neighborhood ${h} Detour`,
    descPattern: (h, loc) =>
      `Take a fresh route ${loc} and find an unexpected angle for ${h}. Snap a proof photo with a short field note.`,
    difficulty: "medium",
    xp: 135,
    time: "35 min",
    badge: "Wayfinder",
  },
  {
    titlePattern: (h, v) => `Micro-Build: ${h} (${v})`,
    descPattern: (h, _loc, v) =>
      `Build, sketch, or practice one self-contained ${h} piece centered on ${v}. Keep it small enough to finish today and share the outcome.`,
    difficulty: "easy",
    xp: 95,
    time: "30 min",
    badge: "Maker Spark",
  },
];

const FLAVOR_VARIANTS = [
  "Golden Hour",
  "Minimalist",
  "Monochrome",
  "Contrast",
  "Rhythm",
  "Hidden Detail",
  "First Principles",
  "Zero-Waste",
  "Street Level",
  "Twilight",
  "Precision",
  "Spontaneous",
];

function buildProceduralQuests(context: QuestContext, count = QUEST_BATCH_SIZE): QuestDefinition[] {
  const hobbies = context.hobbies.length > 0 ? context.hobbies : ["Exploration", "Photography", "Fitness"];
  const avoided = new Set([
    ...context.previousQuestTitles.map((t) => t.toLowerCase()),
    ...(context.completedQuests ?? []).map((t) => t.toLowerCase()),
    ...(context.rejectedQuests ?? []).map((t) => t.toLowerCase()),
  ]);

  const locHint =
    context.location.latitude !== null && context.location.longitude !== null
      ? `near your current coordinates (${context.location.latitude.toFixed(2)}, ${context.location.longitude.toFixed(2)})`
      : "in your local neighborhood";

  const results: QuestDefinition[] = [];
  const baseSeed =
    context.previousQuestTitles.length + (context.rejectedQuests?.length ?? 0) + context.level * 3 + Date.now() % 97;

  for (let attempt = 0; attempt < 24 && results.length < count; attempt++) {
    const hobby = hobbies[(baseSeed + attempt) % hobbies.length];
    const tpl = PROCEDURAL_TEMPLATES[(baseSeed + attempt * 2) % PROCEDURAL_TEMPLATES.length];
    const variant = FLAVOR_VARIANTS[(baseSeed + attempt * 5) % FLAVOR_VARIANTS.length];
    const title = tpl.titlePattern(hobby, variant);

    if (avoided.has(title.toLowerCase()) || results.some((r) => r.title.toLowerCase() === title.toLowerCase())) {
      continue;
    }

    const levelBonus = Math.max(0, context.level - 1) * 10;
    results.push({
      title,
      description: tpl.descPattern(hobby, locHint, variant),
      difficulty: context.level >= 5 && tpl.difficulty === "easy" ? "medium" : tpl.difficulty,
      xp_reward: tpl.xp + levelBonus,
      badge_reward: `${hobby} ${tpl.badge}`,
      estimated_time: tpl.time,
      category: hobby,
    });
  }

  return results;
}

export async function generateQuest(context: QuestContext): Promise<GenerateQuestResult> {
  const promptHobbies = pickHobbiesForPrompt(context.hobbies, context.rejectedQuests?.length ?? 0);
  const difficulty = clampDifficulty(context.level);
  const avoidTitles = [
    ...context.previousQuestTitles,
    ...(context.completedQuests ?? []),
    ...(context.rejectedQuests ?? []),
  ].slice(-12);

  // If the on-device Transformers.js model is loaded and ready, generate with the real local LLM!
  if (aiState.status === "ready") {
    try {
      const prompt = [
        `Generate ${QUEST_BATCH_SIZE} unique real-world RPG side quests as JSON: {"quests":[{"title":string,"description":string,"difficulty":"easy"|"medium"|"hard","xp_reward":number,"badge_reward":string,"estimated_time":string,"category":string}]}`,
        `Hobbies: ${promptHobbies.join(", ") || "Exploration"}`,
        `Player level: ${context.level}, preferred difficulty: ${difficulty}`,
        context.location.latitude !== null && context.location.longitude !== null
          ? `Coordinates: ${context.location.latitude.toFixed(3)}, ${context.location.longitude.toFixed(3)}`
          : "Location: local neighborhood",
        avoidTitles.length > 0 ? `Avoid repeating: ${avoidTitles.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const raw = await runWorkerPrompt(prompt);
      const parsed = extractJson(raw);
      if (isRecord(parsed) && Array.isArray(parsed.quests)) {
        const sanitized = dedupeQuestsByTitle(
          parsed.quests
            .filter(isRecord)
            .map((item) => sanitizeQuest(item, context))
            .filter((q): q is QuestDefinition => q !== null),
        );
        if (sanitized.length > 0) {
          return {
            ok: true,
            quests: sanitized.slice(0, QUEST_BATCH_SIZE),
            model: aiState.modelId,
            offline: true,
          };
        }
      }
    } catch {
      // Fall through to instant local procedural engine
    }
  }

  return {
    ok: true,
    quests: buildProceduralQuests(context, QUEST_BATCH_SIZE),
    model: aiState.status === "ready" ? aiState.modelId : "local-procedural-v1",
    offline: true,
  };
}

export async function recommendBadges(input: {
  questTitle: string;
  category: string;
  level: number;
  existingBadges: string[];
}): Promise<string[]> {
  const existing = new Set(input.existingBadges.map((b) => b.toLowerCase()));
  const candidates = [
    `${input.category} Explorer`,
    `${input.category} Pathfinder`,
    input.level >= 3 ? "Veteran Adventurer" : "First Spark",
    "Local Legend",
  ].filter((name) => !existing.has(name.toLowerCase()));

  return candidates.slice(0, 2);
}
