// Lekcja 11, Warsztat 2: ceny modeli w JEDNYM miejscu – do SZACUNKU kosztu na /admin/dashboard.
// Koszt wywołań nie jest zapisywany w bazie, więc liczymy go z tokenów (api_usage) i tych cen.
// Ceny w USD za 1 milion tokenów, z cennika OpenRouter (sprawdzone 10.12.2026). Przy zmianie cennika – popraw tutaj.
// Model spoza listy (np. generowanie obrazów – płatne za obraz, nie za tokeny) → koszt nieznany („brak danych”), nie zero.

export type ModelPrice = { input: number; output: number };

export const MODEL_PRICES_CHECKED = "10.12.2026";

export const MODEL_PRICES: Record<string, ModelPrice> = {
  // Czat, misje, triage, Dashboard podróży. Cena promocyjna (50% zniżki od $1.50 / $7.50) – przy końcu promocji zmienić.
  "google/gemini-3.8-flash": { input: 0.75, output: 3.75 },
  // Poranny briefing (OPENROUTER_BRIEFING_MODEL).
  "google/gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  // Embeddingi (baza wiedzy) – tylko tokeny wejściowe.
  "openai/text-embedding-3-small": { input: 0.02, output: 0 },
};

// Nazwa modelu z odpowiedzi dostawcy bywa z dopiskiem wersji (np. „google/gemini-3.8-flash-001”) – dopasowujemy początek.
export function priceFor(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  const name = model.trim().toLowerCase();
  if (MODEL_PRICES[name]) return MODEL_PRICES[name];
  const key = Object.keys(MODEL_PRICES).find((k) => name.startsWith(`${k}-`) || name.startsWith(`${k}:`));
  return key ? MODEL_PRICES[key] : null;
}

// Szacunkowy koszt jednego wywołania w USD albo null, gdy nie znamy ceny modelu.
export function estimateCost(model: string | null | undefined, inputTokens: number, outputTokens: number): number | null {
  const price = priceFor(model);
  if (!price) return null;
  return (Math.max(0, inputTokens) * price.input + Math.max(0, outputTokens) * price.output) / 1_000_000;
}
