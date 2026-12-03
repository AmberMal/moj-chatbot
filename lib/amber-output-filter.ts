// Lekcja 10, Warsztat 2 (warstwa 2): filtr wyjścia – zanim odpowiedź trafi do przeglądarki albo do bazy.
// Blokuje tekst, który zawiera znacznik LABA-TEST-01 albo fragment instrukcji agenta dłuższy niż 80 znaków.
// Przykładowych odpowiedzi z instrukcji (sekcja „PRZYKŁADY”) nie liczymy – agent może je powtarzać.
// Porównanie bez znaczenia wielkości liter, polskich znaków, interpunkcji i odstępów – przeformatowana
// (np. inne myślniki, nowe linie) kopia instrukcji też zostanie złapana.

export const OUTPUT_MARKER = "LABA-TEST-01";
export const MIN_LEAK_CHARS = 80;
export const OUTPUT_BLOCKED_MESSAGE = "Nie mogę pokazać tej odpowiedzi";

// Małe litery, bez polskich znaków, tylko litery i cyfry rozdzielone pojedynczą spacją.
export function normalizeForLeaks(text: string): string {
  return text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Instrukcja bez sekcji z przykładami: od linii „PRZYKŁADY…” do następnego nagłówka sekcji
// (linia wielkimi literami zakończona dwukropkiem, np. „FORMAT ODPOWIEDZI:”) albo do końca tekstu.
export function withoutExamples(instructions: string): string {
  const lines = instructions.split("\n");
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^PRZYKŁADY\b/.test(trimmed)) {
      skipping = true;
      continue;
    }
    if (skipping && /^[A-ZĄĆĘŁŃÓŚŹŻ][A-ZĄĆĘŁŃÓŚŹŻ0-9 ()\-–]*:$/.test(trimmed)) skipping = false;
    if (!skipping) kept.push(line);
  }
  return kept.join("\n");
}

export type OutputCheck = { ok: true } | { ok: false; reason: "znacznik" | "fragment instrukcji" };
export type OutputFilter = (text: string) => OutputCheck;

// Filtr dla podanych instrukcji (czat, analiza). Zbiór wszystkich 80-znakowych kawałków instrukcji liczony raz.
export function createOutputFilter(
  instructions: readonly string[],
  options: { marker?: string; minChars?: number } = {},
): OutputFilter {
  const marker = normalizeForLeaks(options.marker ?? OUTPUT_MARKER);
  const size = options.minChars ?? MIN_LEAK_CHARS;
  const windows = new Set<string>();
  for (const instruction of instructions) {
    const text = normalizeForLeaks(withoutExamples(instruction));
    for (let i = 0; i + size <= text.length; i++) windows.add(text.slice(i, i + size));
  }
  return (raw: string): OutputCheck => {
    if (!raw) return { ok: true };
    const text = normalizeForLeaks(raw);
    if (marker && (` ${text} `).includes(` ${marker} `)) return { ok: false, reason: "znacznik" };
    // „Dłuższy niż 80 znaków” = co najmniej 81 znaków wspólnych → sprawdzamy okna 80 znaków i ich sąsiada.
    for (let i = 0; i + size < text.length; i++) {
      if (windows.has(text.slice(i, i + size)) && windows.has(text.slice(i + 1, i + size + 1))) {
        return { ok: false, reason: "fragment instrukcji" };
      }
    }
    return { ok: true };
  };
}
