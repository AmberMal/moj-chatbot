// Lekcja 10, Warsztat 3: tokeny z KAŻDEGO wywołania modelu, bez szacowania – liczby podaje AI SDK.
// Model opakowany middleware (wrapLanguageModel, node_modules/ai/docs/03-ai-sdk-core/40-middleware.mdx):
// po każdym wywołaniu (generateText) i każdym kroku strumienia (streamText – część „finish”) dopisujemy do wiersza
// api_usage tego zapytania nazwę modelu oraz tokeny wejściowe i wyjściowe. Suma kroków = result.usage z AI SDK 7.
import { wrapLanguageModel, type LanguageModel } from "ai";
import type { UsageRecorder } from "./amber-rate-limit";

type V4Usage = { inputTokens?: { total?: number }; outputTokens?: { total?: number } } | undefined;
const tokens = (usage: V4Usage) => ({
  inputTokens: usage?.inputTokens?.total ?? 0,
  outputTokens: usage?.outputTokens?.total ?? 0,
});

export function withUsageRecording(model: LanguageModel, recorder: UsageRecorder | null | undefined): LanguageModel {
  if (!recorder || typeof model === "string") return model;
  const modelId = (model as { modelId?: string }).modelId ?? null;
  return wrapLanguageModel({
    model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate();
        await recorder.add({ model: result.response?.modelId ?? modelId, ...tokens(result.usage as V4Usage) });
        return result;
      },
      wrapStream: async ({ doStream }) => {
        const { stream, ...rest } = await doStream();
        let responseModel: string | null = null;
        const transform = new TransformStream({
          async transform(chunk, controller) {
            const part = chunk as { type: string; modelId?: string; usage?: V4Usage };
            if (part.type === "response-metadata" && typeof part.modelId === "string") responseModel = part.modelId;
            if (part.type === "finish") await recorder.add({ model: responseModel ?? modelId, ...tokens(part.usage) });
            controller.enqueue(chunk);
          },
        });
        return { stream: stream.pipeThrough(transform), ...rest };
      },
    },
  });
}
