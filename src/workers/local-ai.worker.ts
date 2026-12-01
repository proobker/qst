/// <reference lib="webworker" />

import { env, pipeline, type TextGenerationPipeline } from "@huggingface/transformers";

// Allow browser Cache Storage for offline reuse after initial model fetch
env.allowLocalModels = false;
env.useBrowserCache = true;

export type WorkerRequest =
  | { id: string; type: "load"; modelId: string }
  | { id: string; type: "generate"; prompt: string; maxNewTokens?: number; temperature?: number };

export type WorkerProgressEvent = {
  type: "progress";
  status: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
};

export type WorkerResponse =
  | WorkerProgressEvent
  | { type: "ready"; modelId: string; device: string }
  | { id: string; type: "result"; text: string }
  | { id?: string; type: "error"; error: string };

let generator: TextGenerationPipeline | null = null;
let loadedModelId: string | null = null;
let loadingPromise: Promise<TextGenerationPipeline> | null = null;

async function detectDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = self.navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } };
    if (nav?.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        return "webgpu";
      }
    }
  } catch {
    // Fallback to WASM
  }
  return "wasm";
}

async function ensureGenerator(modelId: string): Promise<TextGenerationPipeline> {
  if (generator && loadedModelId === modelId) {
    return generator;
  }
  if (loadingPromise && loadedModelId === modelId) {
    return loadingPromise;
  }

  loadedModelId = modelId;
  loadingPromise = (async () => {
    const device = await detectDevice();
    const pipe = await (pipeline as unknown as (
      task: "text-generation",
      model: string,
      options?: Record<string, unknown>,
    ) => Promise<TextGenerationPipeline>)("text-generation", modelId, {
      device,
      dtype: "q4",
      progress_callback: (info: Record<string, unknown>) => {
        self.postMessage({
          type: "progress",
          status: typeof info.status === "string" ? info.status : "loading",
          file: typeof info.file === "string" ? info.file : undefined,
          progress: typeof info.progress === "number" ? info.progress : undefined,
          loaded: typeof info.loaded === "number" ? info.loaded : undefined,
          total: typeof info.total === "number" ? info.total : undefined,
        } satisfies WorkerProgressEvent);
      },
    });
    generator = pipe;
    self.postMessage({ type: "ready", modelId, device } satisfies WorkerResponse);
    return pipe;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    loadedModelId = null;
    throw err;
  }
}

self.addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === "load") {
      await ensureGenerator(msg.modelId);
      return;
    }

    if (msg.type === "generate") {
      if (!generator) {
        self.postMessage({ id: msg.id, type: "error", error: "Local AI model is not loaded yet." } satisfies WorkerResponse);
        return;
      }

      const output = await generator(
        [
          {
            role: "system",
            content:
              "You are qst's offline RPG quest generator. Respond ONLY with valid JSON matching the requested schema.",
          },
          { role: "user", content: msg.prompt },
        ] as unknown as string,
        {
          max_new_tokens: msg.maxNewTokens ?? 320,
          temperature: msg.temperature ?? 0.7,
          do_sample: true,
          return_full_text: false,
        } as Record<string, unknown>,
      );

      const first = (Array.isArray(output) ? output[0] : output) as unknown as {
        generated_text?: string | Array<{ content?: string }>;
      };
      const generated =
        typeof first?.generated_text === "string"
          ? first.generated_text
          : Array.isArray(first?.generated_text)
            ? String(first.generated_text.at(-1)?.content ?? "")
            : "";

      self.postMessage({ id: msg.id, type: "result", text: generated } satisfies WorkerResponse);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Local AI worker error";
    self.postMessage({ id: msg.type === "generate" ? msg.id : undefined, type: "error", error: message } satisfies WorkerResponse);
  }
});
