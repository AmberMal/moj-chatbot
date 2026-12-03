// Lekcja 6: modele AI w jednym miejscu (tylko serwer – klucz OpenRouter nie trafia do przeglądarki).
// – model rozmowy: zmienna OPENROUTER_MODEL (czat i dashboard na razie tworzą go jak dotąd, w swoich endpointach);
// – model embeddingów: zmienna OPENROUTER_EMBEDDING_MODEL – ten sam model służy do zapisu dokumentów i do pytań.
// Model embeddingów: openrouter.textEmbeddingModel(...) (typy @openrouter/ai-sdk-provider 3.1.0),
// użycie z embed / embedMany z pakietu "ai" (node_modules/ai/docs/03-ai-sdk-core/30-embeddings.mdx).

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { embedMany } from "ai";

function getOpenRouter() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  return apiKey ? createOpenRouter({ apiKey }) : null;
}

// Model rozmowy (null = brak konfiguracji w .env.local).
export function getChatModel() {
  const openrouter = getOpenRouter();
  const modelId = process.env.OPENROUTER_MODEL;
  return openrouter && modelId ? openrouter(modelId) : null;
}

// Lekcja 9: model porannego briefingu – zmienna OPENROUTER_BRIEFING_MODEL, a gdy jej nie ma – model czatu (OPENROUTER_MODEL).
export function getBriefingModel() {
  const openrouter = getOpenRouter();
  const modelId = process.env.OPENROUTER_BRIEFING_MODEL || process.env.OPENROUTER_MODEL;
  return openrouter && modelId ? openrouter(modelId) : null;
}

// Model embeddingów (null = brak konfiguracji w .env.local).
// Sprawdzone 19.11.2026 (lekcja 6, W1 Standard): model openai/text-embedding-3-small, długość embeddingu 1536
// – zgodna z kolumną chunks.embedding vector(1536) i funkcją match_chunks.
export function getEmbeddingModel() {
  const openrouter = getOpenRouter();
  const modelId = process.env.OPENROUTER_EMBEDDING_MODEL;
  return openrouter && modelId ? openrouter.textEmbeddingModel(modelId) : null;
}

// Lekcja 6, Warsztat 2 (krok B): embeddingi wielu tekstów JEDNYM wywołaniem (embedMany).
// null = brak modelu embeddingów w .env.local. Wyniki w tej samej kolejności co teksty.
// Lekcja 10, Warsztat 3: onUsage – tokeny podane przez AI SDK (embedMany → usage.tokens) do rejestru api_usage.
export function getEmbedder(
  onUsage?: (usage: { model: string | null; inputTokens: number; outputTokens: number }) => Promise<void> | void,
): ((values: string[]) => Promise<number[][]>) | null {
  const model = getEmbeddingModel();
  if (!model) return null;
  return async (values) => {
    const { embeddings, usage } = await embedMany({ model, values });
    if (onUsage) await onUsage({ model: process.env.OPENROUTER_EMBEDDING_MODEL ?? null, inputTokens: usage?.tokens ?? 0, outputTokens: 0 });
    return embeddings;
  };
}

// Lekcja 8, Warsztat 2: wyszukiwanie w internecie w JEDNYM miejscu – używa go czat (/api/agent) i misje (/api/missions).
// Te same ustawienia co dotąd w czacie: 3 wyniki, wyszukiwarka dostawcy modelu („native”).
export const WEB_SEARCH_SETTINGS = { maxResults: 3, engine: "native" } as const;

export function createWebSearchTool(openrouter: ReturnType<typeof createOpenRouter>) {
  return openrouter.tools.webSearch(WEB_SEARCH_SETTINGS);
}

// null = brak klucza OpenRouter w .env.local.
export function webSearchTool() {
  const openrouter = getOpenRouter();
  return openrouter ? createWebSearchTool(openrouter) : null;
}
