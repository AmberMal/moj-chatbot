// Lekcja 9, Warsztat 3: wygląd wpisu na stronie /briefings – krótki podgląd i treść podzielona na linie,
// a długie adresy (np. Google News) jako krótki, klikalny napis. Czyste funkcje, bez importów (łatwe testy).

export const PREVIEW_CHARS = 220;

const HEADER = /^(Briefing z |Reakcja na zdarzenie z )/;
const LABEL_ONLY = /^(Podsumowanie \(AI\):|Dane źródłowe:|Przyczyna:)$/;

// Podgląd: pierwsze zdania z podsumowania AI albo „Co się stało” (bez nagłówka z datą), skrócone do pełnego słowa.
export function briefingPreview(content: string, max = PREVIEW_CHARS): string {
  const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
  const first = lines.find((l) => !HEADER.test(l) && !LABEL_ONLY.test(l) && !/^Zdarzenie: /.test(l)) ?? "";
  const text = first.replace(/^(Co się stało|Podsumowanie \(AI\)):\s*/, "");
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

export type ContentLine = { kind: "text"; text: string } | { kind: "link"; url: string } | { kind: "gap" };

// Linia, która jest samym adresem http(s), staje się linkiem; pusta linia – odstępem. Inne adresy zostają tekstem.
export function contentLines(content: string): ContentLine[] {
  return content.split("\n").map((raw): ContentLine => {
    const line = raw.trim();
    if (!line) return { kind: "gap" };
    if (/^https?:\/\/\S+$/i.test(line)) return { kind: "link", url: line };
    return { kind: "text", text: raw.replace(/\s+$/, "") };
  });
}
