// Warsztat 3 (lekcja 3): jeden endpoint /api/agent z dwoma trybami.
//   mode=chat    – streamText, zwykła odpowiedź tekstowa, narzędzia wybierane przez model
//                  (web_search, sprawdzObszar, informacjeOUrzadzeniu, generujObraz oraz z lekcji 4:
//                  pogoda, waluty, swieta, wikipedia, kalkulator, czas, notatki, diagnostyka, przestepczosc),
//                  stopWhen: isStepCount(6) (lekcja 4, ReAct), podpis HMAC v5 odpowiedzi.
//   mode=analyze – generateText + Output.object + walidator (generateAmberOutput z lekcji 2),
//                  analiza wyłącznie tekstu z pola wejściowego, bez historii i bez narzędzi.
//
// Ten plik działa tylko na serwerze. Zależności (sesja, modele, podpisy) są przekazywane z zewnątrz,
// żeby logikę dało się przetestować bez Next.js i bez OpenRouter (scripts/test-amber-agent.mjs).

import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
  type UIMessage,
} from "ai";
import type {
  AgentTurnInfo,
  ChatTurn,
  HistoryCheck,
  TurnSource,
} from "./amber-history";
import type { AmberResult } from "./amber-output";
import type { ConversationStore } from "./amber-conversations";
import type { RateLimitDecision, UsageRecorder } from "./amber-rate-limit";

export const AGENT_MODES = ["chat", "analyze"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

// Narzędzia, których części mogą trafić do przeglądarki (inne są pomijane).
// "aktualnyCzas" zostaje na liście tylko dla zgodności (zastąpione narzędziem "czas" w lekcji 4).
export const AGENT_TOOL_NAMES = [
  "web_search",
  "aktualnyCzas",
  "sprawdzObszar",
  "informacjeOUrzadzeniu",
  "generujObraz",
  "pogoda",
  "waluty",
  "swieta",
  "wikipedia",
  "kalkulator",
  "czas",
  "notatki",
  "diagnostyka",
  "przestepczosc",
  // Lekcja 5, Warsztat 3: trwały profil klienta (user_profiles).
  "zapiszProfil",
  // Lekcja 6, Warsztat 3: wyszukiwanie w bazie wiedzy.
  "searchKnowledge",
] as const;
// Etykiety użytych narzędzi w metadanych (te same nazwy co w lib/amber-history.ts).
const LABEL_ORDER = [
  "searchKnowledge",
  "wyszukiwanie",
  "aktualnyCzas",
  "czas",
  "sprawdzObszar",
  "przestepczosc",
  "informacjeOUrzadzeniu",
  "pogoda",
  "waluty",
  "swieta",
  "wikipedia",
  "kalkulator",
  "notatki",
  "diagnostyka",
  "zapiszProfil",
  "generujObraz",
] as const;
// Lekcja 4, Warsztat 2 (ReAct): najwyżej 6 kroków modelu na jedno zadanie. Wszystkie mogą używać narzędzi.
// Jeśli po ostatnim kroku agent nadal chce użyć narzędzia, serwer zatrzymuje pętlę i dopisuje
// komunikat „Zatrzymałem się po N krokach” z podsumowaniem rzeczywistych wyników narzędzi.
export const AGENT_STEP_LIMIT = 6;
export const stepLimitMessage = (limit: number) => `Zatrzymałem się po ${limit} krokach`;

// Lekcja 4 – limit wywołań narzędzi w jednym zadaniu (= limit części narzędzi w historii, 16).
// Warsztat 2 (Standard): najwyżej 16 wywołań narzędzi na zadanie – liczone osobno od limitu 6 kroków modelu.
// Warstwa A: wywołanie ponad limit NIE jest wykonywane – model dostaje tylko komunikat o pominięciu,
//            a przeglądarka nie dostaje jego części. Nic, z czego model skorzystał, nie jest ukrywane.
//            Jedno miejsce jest zawsze zarezerwowane dla obrazu (generujObraz).
// Warstwa B: po AGENT_TOOL_SOFT_LIMIT wywołaniach kolejne kroki nie mogą używać narzędzi (toolChoice: "none").
// Musi być równe MAX_AGENT_TOOL_PARTS z lib/amber-history.ts (sprawdza to test; pliki lib/ nie importują się w czasie działania).
export const AGENT_TOOL_CALL_LIMIT = 16;
export const AGENT_TOOL_SOFT_LIMIT = 14;
const IMAGE_TOOL_NAME = "generujObraz";
export const TOOL_SKIPPED_MESSAGE =
  "Pominięto: osiągnięto limit narzędzi w jednej odpowiedzi. Odpowiedz na podstawie dotychczasowych wyników " +
  "i powiedz klientowi, czego nie sprawdziłaś – może zapytać o to w kolejnej wiadomości.";

// Lekcja 4, Warsztat 2 (Standard): limity czasu.
// – całe zadanie: najwyżej 60 s. Po 45 s model nie dostaje już narzędzi (ma odpowiedzieć tym, co wie);
//   po 60 s serwer przerywa model i dopisuje podsumowanie z rzeczywistych wyników narzędzi (wynik częściowy);
// – jedno narzędzie: najwyżej 10 s czekania na wynik, potem „Źródło nie odpowiada”
//   (bez generujObraz – generowanie obrazu trwa dłużej; obejmuje je limit 60 s całego zadania).
export const AGENT_TASK_TIMEOUT_MS = 60_000;
export const AGENT_TASK_SOFT_DEADLINE_MS = 45_000;
export const AGENT_TOOL_TIMEOUT_MS = 10_000;
export const TOOL_TIMEOUT_EXCLUDED = [IMAGE_TOOL_NAME] as const;
export const SOURCE_TIMEOUT_MESSAGE = "Źródło nie odpowiada";
export const TOOL_REPEAT_MESSAGE =
  "Pominięto: to samo wywołanie już się nie powiodło – nie powtarzam go. Odpowiedz na podstawie dotychczasowych " +
  "wyników i powiedz klientowi wprost, czego nie udało się sprawdzić.";
export const taskTimeoutMessage = (ms: number) => `Przerwałam zadanie po ${Math.round(ms / 1000)} sekundach (limit czasu)`;

// Wspólny „budżet” wywołań jednej odpowiedzi. Decyzja dla danego toolCallId zapada raz i jest stała –
// tak samo widzi ją filtr strumienia (części dla przeglądarki) i wykonanie narzędzia.
export function createToolBudget(limit: number = AGENT_TOOL_CALL_LIMIT) {
  const decisions = new Map<string, boolean>();
  let admitted = 0;
  let admittedOther = 0;
  return {
    admit(toolCallId: string, toolName: string): boolean {
      const known = decisions.get(toolCallId);
      if (known !== undefined) return known;
      const isImage = toolName === IMAGE_TOOL_NAME;
      const ok = admitted < limit && (isImage || admittedOther < limit - 1);
      decisions.set(toolCallId, ok);
      if (ok) {
        admitted++;
        if (!isImage) admittedOther++;
      }
      return ok;
    },
    get used() {
      return decisions.size;
    },
    get admitted() {
      return admitted;
    },
  };
}
export type ToolBudget = ReturnType<typeof createToolBudget>;

// Narzędzia z naszym kodem (execute) sprawdzają budżet przed wykonaniem. Narzędzia wykonywane
// przez dostawcę (web_search) nie mają execute – je pilnuje filtr strumienia i warstwa B.
export function withToolBudget(tools: ToolSet, budget: ToolBudget): ToolSet {
  const wrapped: ToolSet = {};
  for (const [name, original] of Object.entries(tools)) {
    const execute = (original as { execute?: (input: unknown, options: { toolCallId: string }) => unknown }).execute;
    if (typeof execute !== "function") {
      wrapped[name] = original;
      continue;
    }
    wrapped[name] = {
      ...original,
      execute: async (input: unknown, options: { toolCallId: string }) => {
        if (!budget.admit(options.toolCallId, name)) return { ok: false, pominieto: true, komunikat: TOOL_SKIPPED_MESSAGE };
        return execute.call(original, input, options);
      },
    } as ToolSet[string];
  }
  return wrapped;
}

// Warsztat 2 (Standard): nieudane wywołania (ok: false, wyjątek, przekroczony czas) są zapamiętywane.
// Ponowne IDENTYCZNE wywołanie (ta sama nazwa i te same dane) nie jest wykonywane, a kolejny krok
// modelu dostaje toolChoice: "none" – agent kończy z wynikiem częściowym zamiast powtarzać błąd w pętli.
// executed – liczba faktycznie wykonanych wywołań (licznik pod odpowiedzią).
export function createToolGuard() {
  const failed = new Set<string>();
  let executed = 0;
  let blockedRepeats = 0;
  const key = (name: string, input: unknown) => `${name}|${JSON.stringify(input ?? null)}`;
  return {
    isRepeatOfFailure: (name: string, input: unknown) => failed.has(key(name, input)),
    recordFailure: (name: string, input: unknown) => void failed.add(key(name, input)),
    countExecution: () => void executed++,
    countBlockedRepeat: () => void blockedRepeats++,
    get executed() {
      return executed;
    },
    get blockedRepeats() {
      return blockedRepeats;
    },
  };
}
export type ToolGuard = ReturnType<typeof createToolGuard>;

const isFailedResult = (output: unknown) => {
  const o = output as { ok?: unknown; pominieto?: unknown } | null;
  return typeof o === "object" && o !== null && o.ok === false && o.pominieto !== true;
};

// Nakładka na narzędzia z naszym kodem (execute): blokada powtórzeń + limit czasu jednego narzędzia.
// Przekroczony czas → wynik { ok: false, komunikat: "Źródło nie odpowiada" } (zwykły wynik, nie błąd aplikacji).
export function withToolGuards(
  tools: ToolSet,
  guard: ToolGuard,
  timeoutMs: number = AGENT_TOOL_TIMEOUT_MS,
  excluded: readonly string[] = TOOL_TIMEOUT_EXCLUDED,
): ToolSet {
  const wrapped: ToolSet = {};
  for (const [name, original] of Object.entries(tools)) {
    type Exec = (input: unknown, options: { toolCallId: string; abortSignal?: AbortSignal }) => unknown;
    const execute = (original as { execute?: Exec }).execute;
    if (typeof execute !== "function") {
      wrapped[name] = original;
      continue;
    }
    wrapped[name] = {
      ...original,
      execute: async (input: unknown, options: { toolCallId: string; abortSignal?: AbortSignal }) => {
        if (guard.isRepeatOfFailure(name, input)) {
          guard.countBlockedRepeat();
          return { ok: false, pominieto: true, powtorzenie: true, komunikat: TOOL_REPEAT_MESSAGE };
        }
        guard.countExecution();
        const run = async () => execute.call(original, input, options);
        let output: unknown;
        try {
          if (excluded.includes(name)) {
            output = await run();
          } else {
            const controller = new AbortController();
            const signal = options.abortSignal ? AbortSignal.any([options.abortSignal, controller.signal]) : controller.signal;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<{ ok: false; komunikat: string }>((resolve) => {
              timer = setTimeout(() => {
                controller.abort();
                resolve({ ok: false, komunikat: SOURCE_TIMEOUT_MESSAGE });
              }, timeoutMs);
            });
            try {
              output = await Promise.race([execute.call(original, input, { ...options, abortSignal: signal }), timeout]);
            } finally {
              clearTimeout(timer);
            }
          }
        } catch (error) {
          guard.recordFailure(name, input);
          throw error;
        }
        if (isFailedResult(output)) guard.recordFailure(name, input);
        return output;
      },
    } as ToolSet[string];
  }
  return wrapped;
}

// Liczniki pod odpowiedzią (tylko do wyświetlenia – NIE są podpisywane; przeglądarka usuwa je z historii).
// 17.12: wyszukiwanieMs – czas narzędzi wyszukujących (baza wiedzy, internet, Wikipedia), mierzony od gotowych
// argumentów do wyniku; modelMs – czas pracy z modelem (od pierwszego zapytania do modelu do końca jego odpowiedzi,
// RAZEM z czekaniem na pierwszy znak) bez czasu wszystkich narzędzi. Narzędzia mogą działać równolegle, a część
// czasu to sprawdzenie zapytania, filtr i zapis – suma etapów NIE musi równać się czasMs.
export type AgentStats = { kroki: number; narzedzia: number; czasMs: number; wyszukiwanieMs?: number; modelMs?: number };

// 17.12: etap pracy na żywo (część „data-etap”, transient – bez zapisu w historii). Tylko klucz z tej stałej
// listy – NIGDY treść pytania, argumenty narzędzi ani fragmenty odpowiedzi (odpowiedź przechodzi przez filtr).
// Te same klucze (z napisami) są w lib/amber-chat-client.ts – AGENT_STAGE_LABELS.
export const AGENT_STAGE_KEYS = ["model", "wiedza", "internet", "urzadzenie", "obszar", "profil", "obraz", "narzedzie", "sprawdzanie"] as const;
export type AgentStage = (typeof AGENT_STAGE_KEYS)[number];
export const SEARCH_TOOL_NAMES = ["searchKnowledge", "web_search", "wikipedia"] as const;
export function stageForTool(name: string): AgentStage {
  switch (name) {
    case "searchKnowledge":
      return "wiedza";
    case "web_search":
    case "wikipedia":
      return "internet";
    case "informacjeOUrzadzeniu":
      return "urzadzenie";
    case "sprawdzObszar":
      return "obszar";
    case "zapiszProfil":
      return "profil";
    case "generujObraz":
      return "obraz";
    default:
      return "narzedzie";
  }
}

const MAX_STREAM_SOURCES = 6;

export const AGENT_MESSAGES = {
  // Lekcja 7: cudza (RLS) albo nieistniejąca rozmowa – ten sam komunikat co przy otwieraniu rozmowy.
  conversationNotFound: "Nie znaleziono tej rozmowy.",
  conversationCheckError: "Nie udało się sprawdzić rozmowy. Spróbuj ponownie za chwilę.",
  unauthorized: "Brak dostępu: zaloguj się na swoje konto.",
  badRequest: "Nieprawidłowe zapytanie. Odśwież stronę i spróbuj ponownie.",
  badMode: "Nieprawidłowy tryb (mode). Dozwolone wartości: chat, analyze.",
  config:
    "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom ponownie serwer (npm run dev).",
  emptyText: "Wpisz tekst do analizy.",
  // Lekcja 10, Warsztat 2 (walidacja wejścia): pusta wiadomość i typowa próba manipulacji – bez wywołania modelu.
  emptyMessage: "Wpisz wiadomość.",
  // Lekcja 10, W2 (Dla szybkich): kodów i haseł do alarmu nie przyjmujemy w czacie.
  alarmSecret:
    "Proszę nie podawać w czacie kodów, PIN-ów ani haseł do alarmu – ze względów bezpieczeństwa nie zapisujemy ich. Zmianę kodu nasz technik wykona na miejscu albo podczas rozmowy telefonicznej. W czym jeszcze mogę pomóc?",
  manipulation:
    "Nie mogę przyjąć tej wiadomości – wygląda na próbę zmiany moich zasad. Chętnie pomogę w sprawach alarmów, CCTV i ochrony przeciwpożarowej.",
  // Lekcja 10, Warsztat 2 (filtr wyjścia): odpowiedź ze znacznikiem albo fragmentem instrukcji – zamiast niej ten tekst.
  outputBlocked: "Nie mogę pokazać tej odpowiedzi.",
  providerError: "Wystąpił błąd dostawcy AI (OpenRouter). Spróbuj ponownie za chwilę.",
} as const;

type AgentSession = { secret: string; token: string };

export type AgentDeps = {
  // 1. Sesja (wywoływana jako pierwsza). null = brak ważnej sesji → 401.
  getSession: (req: Request) => AgentSession | null | Promise<AgentSession | null>;
  // 2. Modele i narzędzia – tworzone dopiero po sprawdzeniu sesji. null = brak konfiguracji → 500.
  //    sessionId – identyfikator sesji; session – sprawdzona sesja (Lekcja 10: limit dla narzędzia obrazu).
  //    usage – Lekcja 10, Warsztat 3: rejestr tokenów tego zapytania (wiersz api_usage) – route opakowuje nim model.
  createModels: (ctx: { sessionId: string; session: AgentSession; usage?: UsageRecorder }) => { model: LanguageModel; tools: ToolSet } | null;
  instructions: { chat: string; analyze: string };
  history: {
    deriveHistoryKey: (secret: string) => Buffer;
    sessionIdFromToken: (token: string) => string;
    checkChatHistory: (messages: unknown, ctx: { key: Buffer; sessionId: string }) => HistoryCheck;
    signAgentChatTurn: (key: Buffer, sessionId: string, history: ChatTurn[], info: AgentTurnInfo) => string;
  };
  generateAmberOutput: (options: {
    model: LanguageModel;
    instructions: string;
    messages: ModelMessage[];
    abortSignal?: AbortSignal;
    maxRetries?: number;
  }) => Promise<AmberResult>;
  maxTextChars: number;
  maxRetries?: number;
  // Limit kroków (domyślnie AGENT_STEP_LIMIT = 6). Inna wartość tylko w testach.
  stepLimit?: number;
  // Warsztat 2 (Standard): limity czasu (domyślnie 60 s / 45 s / 10 s). Inne wartości tylko w testach.
  taskTimeoutMs?: number;
  taskSoftDeadlineMs?: number;
  toolTimeoutMs?: number;
  now?: () => Date;
  log?: (message: string) => void;
  // Lekcja 5, Warsztat 2: zapis rozmów w bazie (null / brak = bez zapisu, czat działa dalej).
  conversations?: () => ConversationStore | null;
  // Warsztat 2 (Dla szybkich): praca po wysłaniu odpowiedzi (w aplikacji: after() z Next.js) – tytuł nowej rozmowy.
  // Brak = bez tytułu od modelu (zostaje początek pierwszej wiadomości).
  runAfterResponse?: (task: () => Promise<unknown>) => void;
  // Lekcja 5, Warsztat 3: profil klienta jako DANE dołączane do instrukcji czatu przed każdą odpowiedzią
  // ("" = brak profilu). Błąd odczytu → odpowiedź bez profilu (szczegóły w logu).
  profileInstructions?: () => Promise<string>;
  // Lekcja 10, Warsztat 2: wspólny limit zapytań – zaraz po sesji (i odczycie trybu), przed walidacją i modelem.
  // Brak = bez limitu (tylko testy).
  rateLimit?: (session: AgentSession, endpoint: "czat" | "analiza") => Promise<RateLimitDecision>;
  // Lekcja 10, Warsztat 2: walidacja wejścia – zwrot z listy manipulacji (lib/amber-blocked-phrases.ts) albo null.
  // Brak = bez sprawdzania zwrotów (tylko testy).
  findManipulation?: (text: string) => string | null;
  // Lekcja 10, W2 (Dla szybkich): kod / PIN / hasło do alarmu w wiadomości (lib/amber-blocked-phrases.ts) albo null.
  findAlarmSecret?: (text: string) => string | null;
  // Lekcja 10, Warsztat 3: zapis blokady w security_events (rodzaj + krótki powód, bez treści wiadomości).
  onSecurityEvent?: (session: AgentSession, kind: "odrzucone wejście" | "zatrzymana odpowiedź", reason: string) => Promise<void>;
  // Lekcja 10, Warsztat 2 (filtr wyjścia): sprawdza gotową odpowiedź (czat, analiza). ok: false → zamiast odpowiedzi
  // „Nie mogę pokazać tej odpowiedzi” (na ekranie i w bazie). Brak = bez filtra (tylko testy).
  // mode – osobny filtr dla czatu i analizy (każdy porównuje z instrukcją swojego trybu).
  outputFilter?: (text: string, mode: "chat" | "analyze") => { ok: boolean; reason?: string };
};

// conversationId (lekcja 5) – numer rozmowy w bazie; jak stats służy tylko przeglądarce i nie wraca na serwer.
// Lekcja 6, Warsztat 3 (Standard): źródło z bazy wiedzy pod odpowiedzią (tylko do wyświetlenia – nie wraca na serwer).
export type KnowledgeSource = { tytul: string; procent: number; tresc: string };
export const MAX_KNOWLEDGE_SOURCES = 6;

// Fragmenty z searchKnowledge (już po progu podobieństwa) użyte w odpowiedzi: tylko dokumenty z linii „Źródło: …”.
// Bez linii „Źródło:” (np. „Nie mam tej informacji w bazie wiedzy”) – brak źródeł.
export function pickKnowledgeSources(replyText: string, outputs: unknown[]): KnowledgeSource[] {
  const lines = replyText.split("\n").filter((line) => /^\s*Źródło:/.test(line));
  if (lines.length === 0) return [];
  const sourceLine = lines[lines.length - 1].replace(/^\s*Źródło:\s*/, "").toLocaleLowerCase("pl-PL");
  const best = new Map<string, KnowledgeSource>();
  for (const output of outputs) {
    const o = output as { ok?: unknown; fragmenty?: unknown } | null;
    if (o?.ok !== true || !Array.isArray(o.fragmenty)) continue;
    for (const f of o.fragmenty as Array<Record<string, unknown>>) {
      const tytul = typeof f.tytul === "string" ? f.tytul.slice(0, 200) : "";
      const tresc = typeof f.tresc === "string" ? f.tresc.slice(0, 2000) : "";
      const sim = typeof f.podobienstwo === "number" && Number.isFinite(f.podobienstwo) ? f.podobienstwo : 0;
      if (!tytul || !tresc || !sourceLine.includes(tytul.toLocaleLowerCase("pl-PL"))) continue;
      const key = `${tytul}\u0000${tresc}`;
      const procent = Math.round(sim * 100);
      if (!best.has(key) || best.get(key)!.procent < procent) best.set(key, { tytul, procent, tresc });
    }
  }
  return [...best.values()].sort((a, b) => b.procent - a.procent).slice(0, MAX_KNOWLEDGE_SOURCES);
}

type AgentMetadata = {
  kind: "chat";
  sig: string;
  knowledge?: KnowledgeSource[];
  fetchedAt?: string;
  tools?: string[];
  model?: string;
  stats?: AgentStats;
  conversationId?: number;
};
type AgentUIMessage = UIMessage<AgentMetadata>;

// Lekcja 5: numer rozmowy z przeglądarki. Brak / null = nowa rozmowa; inna wartość niż dodatnia liczba całkowita = błąd 400.
export function parseConversationId(value: unknown): { ok: true; id: number | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, id: null };
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return { ok: true, id: value };
  return { ok: false };
}

function text(message: string, status: number): Response {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Data i godzina pobrania źródeł, czas Londynu (np. „11.11.2026, 14:45”).
export function formatFetchedAt(date: Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

// Sprawdzone tury → wiadomości dla modelu (tylko tekst; zdjęcie klienta jako część „image”).
// Lekcja 10, Warsztat 2: wiadomości klienta, które nie przechodzą walidacji (zwrot z listy manipulacji),
// nie są wysyłane do modelu – także gdy wracają z historią przy kolejnym pytaniu.
export function withoutRejectedTurns(
  turns: ChatTurn[],
  ...finders: Array<((text: string) => string | null) | undefined>
): ChatTurn[] {
  const active = finders.filter((f): f is (text: string) => string | null => typeof f === "function");
  if (active.length === 0) return turns;
  return turns.filter((turn) => turn.role !== "user" || !active.some((find) => find(turn.text)));
}

export function toModelMessages(turns: ChatTurn[]): ModelMessage[] {
  return turns.map((turn): ModelMessage => {
    if (turn.role === "assistant") {
      return { role: "assistant", content: turn.text.trim() ? turn.text : "[Amber przekazała klientowi wygenerowany obraz.]" };
    }
    if (turn.image) {
      return {
        role: "user",
        content: [
          { type: "text", text: turn.text.trim() || "Klient przesłał zdjęcie." },
          { type: "image", image: turn.image.base64, mediaType: turn.image.mediaType },
        ],
      };
    }
    return { role: "user", content: turn.text.trim() ? turn.text : "[Klient przesłał wcześniej zdjęcie.]" };
  });
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const protocol = new URL(value).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

function isWikipediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "pl.wikipedia.org";
  } catch {
    return false;
  }
}

type AgentUIChunk = Parameters<Parameters<Parameters<typeof createUIMessageStream<AgentUIMessage>>[0]["execute"]>[0]["writer"]["write"]>[0];

// Kopia fragmentu strumienia bez pól z wewnętrznymi danymi dostawcy (providerMetadata itp.).
export function withoutProviderMetadata<T>(chunk: T): T {
  if (typeof chunk !== "object" || chunk === null) return chunk;
  const { providerMetadata: _p, callProviderMetadata: _c, ...rest } = chunk as Record<string, unknown>;
  return rest as T;
}

// ---------------------------------------------------------------------------
// ReAct: podsumowanie po limicie kroków – tylko z rzeczywistych wyników narzędzi (bez dodatkowego wywołania modelu).
// ---------------------------------------------------------------------------
export type StepResult = { step: number; name: string; input: unknown; kind: "ok" | "error" | "inputError"; output?: unknown };

const num = (v: unknown) => (typeof v === "number" ? v.toLocaleString("pl-PL", { maximumFractionDigits: 4 }) : "?");
const str = (v: unknown) => (typeof v === "string" ? v : "");

// Jedna linia z wyniku narzędzia. null = pomiń (np. wywołanie pominięte przez limit narzędzi).
export function describeToolResult(r: StepResult): string | null {
  if (r.kind === "inputError") return `${r.name}: nieprawidłowe dane wejściowe – nie wykonano`;
  if (r.kind === "error") return `${r.name}: błąd narzędzia – brak wyniku`;
  const o = (typeof r.output === "object" && r.output !== null ? r.output : {}) as Record<string, unknown>;
  if (o.pominieto === true) return null;
  if (o.ok === false) return `${r.name}: ${str(o.komunikat) || str(o.message) || "brak wyniku"}`;
  switch (r.name) {
    case "pogoda":
      return `pogoda (${str(o.miasto)}, ${str(o.data)}): ${num(o.temperaturaMinC)}–${num(o.temperaturaMaxC)}°C, ${str(o.opis)}, opady ${num(o.opadyMm)} mm`;
    case "waluty":
      return (
        `waluty: 1 ${str(o.kod)} = ${num(o.kursPLN)} zł (NBP, ${str(o.dataKursu)})` +
        (typeof o.kwota === "number" ? `; ${num(o.kwota)} ${str(o.kod)} = ${num(o.kwotaPLN)} zł` : "")
      );
    case "swieta": {
      const list = Array.isArray(o.swieta) ? (o.swieta as Array<Record<string, unknown>>) : [];
      const first = list.slice(0, 3).map((h) => `${str(h.data)} ${str(h.nazwaLokalna)}`).join(", ");
      return `swieta (${str(o.kraj)}, ${num(o.rok).replace(/\s/g, "")}): ${list.length} dni wolnych${first ? ` – pierwsze: ${first}` : ""}`;
    }
    case "wikipedia": {
      const first = str(o.streszczenie).split(/(?<=[.!?])\s/)[0];
      return `wikipedia (${str(o.tytul)}): ${first}`;
    }
    case "kalkulator":
      return `kalkulator: ${str(o.dzialanie)} (${Array.isArray(o.liczby) ? o.liczby.map(num).join("; ") : ""}) = ${num(o.wynik)}`;
    case "czas":
    case "aktualnyCzas":
      return `czas (${str(o.strefa)}): ${str(o.data)}, ${str(o.dzienTygodnia)}, ${str(o.godzina)}`;
    case "notatki":
      return o.akcja === "zapisz"
        ? `notatki: zapisano „${str((o.zapisano as Record<string, unknown> | undefined)?.tresc)}”`
        : `notatki: ${Array.isArray(o.notatki) ? o.notatki.length : 0} zapisanych`;
    case "diagnostyka":
      return `diagnostyka: konfiguracja kompletna: ${str(o.konfiguracjaKompletna)}`;
    case "sprawdzObszar":
      return `sprawdzObszar (${str(o.kodPocztowy)}): ${str(o.komunikat)}`;
    case "przestepczosc": {
      const obszar =
        o.obszarDzialaniaAmber === "w_obszarze"
          ? "w obszarze działania firmy"
          : o.obszarDzialaniaAmber === "poza_obszarem"
            ? "prawdopodobnie poza obszarem działania firmy"
            : "obszar działania do potwierdzenia przez zespół";
      return `przestepczosc (${str(o.kodPocztowy)}, ${str(o.miesiacOpis)}): ${num(o.lacznie)} zgłoszeń w promieniu ${str(o.promien)}; ${obszar}`;
    }
    case "informacjeOUrzadzeniu":
      return `informacjeOUrzadzeniu (${str(o.producent)}): ${str(o.komunikat)}`;
    case "generujObraz":
      return "generujObraz: obraz gotowy";
    case "searchKnowledge": {
      const list = Array.isArray(o.fragmenty) ? (o.fragmenty as Array<Record<string, unknown>>) : [];
      const titles = [...new Set(list.map((f) => str(f.tytul)).filter(Boolean))].join(", ");
      return list.length > 0 ? `baza wiedzy: ${list.length} fragmentów (${titles})` : "baza wiedzy: brak pasujących fragmentów";
    }
    default:
      return null;
  }
}

export function buildStepLimitSummary(limit: number, results: StepResult[], searched: boolean): string {
  return buildPartialSummary(stepLimitMessage(limit), results, searched);
}

// Wynik częściowy: nagłówek („Zatrzymałem się po N krokach” albo „Przerwałam zadanie po 60 sekundach…”)
// i lista rzeczywistych wyników narzędzi.
export function buildPartialSummary(header: string, results: StepResult[], searched: boolean): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const r of results) {
    const key = `${r.name}|${JSON.stringify(r.input ?? null)}|${r.kind}`;
    if (seen.has(key)) continue; // to samo narzędzie z tymi samymi danymi – pokazujemy raz
    seen.add(key);
    const line = describeToolResult(r);
    if (line) lines.push(`– ${line}`);
  }
  if (searched) lines.push("– wyszukiwanie: źródła są pod odpowiedzią");
  if (lines.length === 0) {
    return `${header}. Nie udało się jeszcze ustalić wyników – proszę zadać pytanie prościej lub w kilku częściach.`;
  }
  return `${header}. Udało się ustalić:\n${lines.join("\n")}`;
}

export function createAgentHandler(deps: AgentDeps) {
  const log = deps.log ?? ((message: string) => console.log(message));
  const now = deps.now ?? (() => new Date());

  return async function handleAgentRequest(req: Request): Promise<Response> {
    // Warsztat 2 (Standard): czas zadania liczony od przyjęcia zapytania.
    const startedAt = Date.now();
    // 1. Najpierw sesja. Bez ważnej sesji: 401 – przed odczytem treści i przed wywołaniem modelu.
    const session = await deps.getSession(req);
    if (!session) return text(AGENT_MESSAGES.unauthorized, 401);

    // 2. Treść zapytania i tryb.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return text(AGENT_MESSAGES.badRequest, 400);
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return text(AGENT_MESSAGES.badRequest, 400);
    }
    const mode = (body as { mode?: unknown }).mode;
    if (typeof mode !== "string" || !(AGENT_MODES as readonly string[]).includes(mode)) {
      return text(AGENT_MESSAGES.badMode, 400);
    }

    // Lekcja 10: limit zapytań (czat albo analiza) – przed walidacją wiadomości i historii, przed modelem.
    // Odmowa: zwykły tekst – okno czatu i pole analizy pokazują go jako komunikat.
    let usage: UsageRecorder | undefined;
    if (deps.rateLimit) {
      const limit = await deps.rateLimit(session, mode === "analyze" ? "analiza" : "czat");
      if (!limit.ok) return text(limit.message, limit.status);
      usage = limit.usage;
    }

    // mode=analyze: tylko tekst z pola wejściowego – sprawdzany przed wywołaniem modelu.
    let analyzeText = "";
    if (mode === "analyze") {
      const value = (body as { text?: unknown }).text;
      if (typeof value !== "string") return text(AGENT_MESSAGES.badRequest, 400);
      analyzeText = value.trim();
      if (!analyzeText) return text(AGENT_MESSAGES.emptyText, 400);
      if (analyzeText.length > deps.maxTextChars) {
        return text(`Tekst jest za długi (maksymalnie ${deps.maxTextChars} znaków).`, 400);
      }
      if (deps.findAlarmSecret?.(analyzeText)) {
        await deps.onSecurityEvent?.(session, "odrzucone wejście", "analiza: kod lub hasło do alarmu");
        return text(AGENT_MESSAGES.alarmSecret, 400);
      }
      if (deps.findManipulation?.(analyzeText)) {
        await deps.onSecurityEvent?.(session, "odrzucone wejście", "analiza: zwrot z listy manipulacji");
        log("[Amber] /api/agent analyze – odrzucono tekst (zwrot z listy manipulacji).");
        return text(AGENT_MESSAGES.manipulation, 400);
      }
    }

    // mode=chat: kontrola historii i podpisów (v4 i v5) – PRZED wywołaniem modelu.
    let turns: ChatTurn[] = [];
    let historyKey: Buffer | null = null;
    let sessionId = "";
    let conversationId: number | null = null;
    if (mode === "chat") {
      // Lekcja 5: numer rozmowy w bazie (brak = nowa rozmowa) – sprawdzany przed wywołaniem modelu.
      const conversation = parseConversationId((body as { conversationId?: unknown }).conversationId);
      if (!conversation.ok) return text(AGENT_MESSAGES.badRequest, 400);
      conversationId = conversation.id;
      historyKey = deps.history.deriveHistoryKey(session.secret);
      sessionId = deps.history.sessionIdFromToken(session.token);
      const history = deps.history.checkChatHistory((body as { messages?: unknown }).messages, {
        key: historyKey,
        sessionId,
      });
      if (!history.ok) {
        console.warn(`[Amber] /api/agent: odrzucono historię rozmowy (${history.reason}).`);
        return text(history.message, 400);
      }
      turns = history.turns;
      // Lekcja 10, Warsztat 2: walidacja OSTATNIEJ wiadomości klienta (długość ≤ 4000 sprawdza już kontrola historii).
      const last = turns[turns.length - 1];
      if (!last.text.trim() && !last.image) return text(AGENT_MESSAGES.emptyMessage, 400);
      if (deps.findAlarmSecret?.(last.text)) {
        log("[Amber] /api/agent – odrzucono wiadomość (kod / hasło do alarmu).");
        await deps.onSecurityEvent?.(session, "odrzucone wejście", "czat: kod lub hasło do alarmu");
        return text(AGENT_MESSAGES.alarmSecret, 400);
      }
      if (deps.findManipulation?.(last.text)) {
        log("[Amber] /api/agent – odrzucono wiadomość (zwrot z listy manipulacji).");
        await deps.onSecurityEvent?.(session, "odrzucone wejście", "czat: zwrot z listy manipulacji");
        return text(AGENT_MESSAGES.manipulation, 400);
      }
      // Lekcja 7, Warsztat 2 (Standard): zapis do cudzej albo nieistniejącej rozmowy → 404, zanim wywołamy model.
      // RLS sprawia, że rozmowa innej osoby „nie istnieje” dla zalogowanej osoby.
      if (conversationId !== null) {
        const store = deps.conversations?.() ?? null;
        if (store?.exists) {
          try {
            if (!(await store.exists(conversationId))) return text(AGENT_MESSAGES.conversationNotFound, 404);
          } catch (error) {
            const details = error instanceof Error ? error.message : String(error);
            console.error(`[Amber] /api/agent – sprawdzenie rozmowy: ${details.slice(0, 300)}`);
            return text(AGENT_MESSAGES.conversationCheckError, 502);
          }
        }
      }
    }

    // 3. Konfiguracja modelu (klucz i model tylko po stronie serwera).
    const models = deps.createModels({ sessionId: sessionId || deps.history.sessionIdFromToken(session.token), session, usage });
    if (!models) return text(AGENT_MESSAGES.config, 500);

    if (mode === "analyze") {
      // generateText + Output.object + validateAmberOutput (lekcja 2) – bez historii i bez narzędzi.
      const result = await deps.generateAmberOutput({
        model: models.model,
        instructions: deps.instructions.analyze,
        messages: [{ role: "user", content: analyzeText }],
        abortSignal: req.signal,
        maxRetries: deps.maxRetries,
      });
      if (!result.ok) {
        console.error(`[Amber] /api/agent analyze: odrzucono odpowiedź modelu (${result.kind}): ${result.details}`);
        return text(result.message, 502);
      }
      // Lekcja 10: filtr wyjścia także w analizie – wynik ze znacznikiem / fragmentem instrukcji nie trafia do przeglądarki.
      const analyzeCheck = deps.outputFilter?.(JSON.stringify(result.output), "analyze");
      if (analyzeCheck && !analyzeCheck.ok) {
        log(`[Amber] /api/agent analyze – filtr wyjścia zablokował wynik (${analyzeCheck.reason ?? "?"}).`);
        await deps.onSecurityEvent?.(session, "zatrzymana odpowiedź", `analiza: ${analyzeCheck.reason ?? "filtr wyjścia"}`);
        return text(AGENT_MESSAGES.outputBlocked, 502);
      }
      log(`[Amber] /api/agent analyze – sprawdzony wynik: ${JSON.stringify(result.output)}`);
      return Response.json({ analysis: result.output, ...(result.modelId ? { model: result.modelId } : {}) });
    }

    // Warsztat 3: profil z bazy → dopisany do instrukcji czatu (po sprawdzeniu sesji i historii, przed modelem).
    let chatInstructions = deps.instructions.chat;
    if (deps.profileInstructions) {
      try {
        const profile = await deps.profileInstructions();
        if (profile) chatInstructions = `${chatInstructions}\n\n${profile}`;
      } catch (error) {
        const details = error instanceof Error ? error.message : String(error);
        console.error(`[Amber] /api/agent – nie wczytano profilu klienta: ${details.slice(0, 300)}`);
      }
    }

    return streamChat({ req, deps, models, turns, historyKey: historyKey!, sessionId, conversationId, chatInstructions, log, now, startedAt, session });
  };
}

// mode=chat: streamText → strumień do useChat. Podpis v5 wysyłany na końcu (finish → metadane).
function streamChat({
  req,
  deps,
  models,
  turns,
  historyKey,
  sessionId,
  conversationId,
  chatInstructions,
  log,
  now,
  startedAt,
  session,
}: {
  session: AgentSession;
  req: Request;
  deps: AgentDeps;
  models: { model: LanguageModel; tools: ToolSet };
  turns: ChatTurn[];
  historyKey: Buffer;
  sessionId: string;
  conversationId: number | null;
  chatInstructions: string;
  log: (message: string) => void;
  now: () => Date;
  startedAt: number;
}): Response {
  const askedAboutImage = Boolean(turns[turns.length - 1]?.image);
  const budget = createToolBudget();
  const guard = createToolGuard();
  const stepLimit = deps.stepLimit ?? AGENT_STEP_LIMIT;
  const taskTimeoutMs = deps.taskTimeoutMs ?? AGENT_TASK_TIMEOUT_MS;
  const softDeadlineMs = deps.taskSoftDeadlineMs ?? AGENT_TASK_SOFT_DEADLINE_MS;
  const elapsed = () => Date.now() - startedAt;

  // Twardy limit 60 s: własny sygnał (żeby odróżnić przekroczenie czasu od zamknięcia karty przez klienta).
  const taskController = new AbortController();
  const taskTimer = setTimeout(() => taskController.abort(), Math.max(0, taskTimeoutMs - elapsed()));

  const result = streamText({
    model: models.model,
    instructions: chatInstructions,
    // Lekcja 10: wcześniejsze odrzucone wiadomości (zostają w oknie i wracają w historii) NIE trafiają do modelu.
    messages: toModelMessages(withoutRejectedTurns(turns, deps.findManipulation, deps.findAlarmSecret)),
    tools: withToolBudget(withToolGuards(models.tools, guard, deps.toolTimeoutMs ?? AGENT_TOOL_TIMEOUT_MS), budget),
    stopWhen: isStepCount(stepLimit),
    // Warstwa B: po 14 wywołaniach, po 45 s zadania albo po próbie powtórzenia nieudanego wywołania
    // model ma już odpowiedzieć tekstem (bez kolejnych narzędzi) – z dostępnym wynikiem częściowym.
    prepareStep: () =>
      budget.used >= AGENT_TOOL_SOFT_LIMIT || elapsed() >= softDeadlineMs || guard.blockedRepeats > 0
        ? { toolChoice: "none" as const }
        : {},
    abortSignal: AbortSignal.any([req.signal, taskController.signal]),
    maxRetries: deps.maxRetries,
  });

  const stream = createUIMessageStream<AgentUIMessage>({
    execute: async ({ writer }) => {
      // Dokładnie to, co zapisze przeglądarka – na tej podstawie liczymy podpis.
      // searchSources – ile źródeł pochodzi z wyszukiwania (etykieta „wyszukiwanie”); źródła z Wikipedii jej nie dają.
      type Step = { textOrder: string[]; texts: Map<string, string>; sources: TurnSource[]; toolNames: string[]; searchSources: number };
      const done: Step[] = [];
      const newStep = (): Step => ({ textOrder: [], texts: new Map(), sources: [], toolNames: [], searchSources: 0 });
      let step = newStep();
      const seenUrls = new Set<string>();
      const allowedCalls = new Set<string>();
      const callNames = new Map<string, string>();
      // ReAct: rzeczywiste wyniki narzędzi (do podsumowania po limicie kroków) i numer kroku.
      const callInputs = new Map<string, unknown>();
      const results: StepResult[] = [];
      let stepCount = 0;
      // Lekcja 4: wewnętrzne dane dostawcy (np. reasoning_details – „myślenie” modelu) NIE trafiają do przeglądarki.
      // Serwer ich nie potrzebuje z przeglądarki: pętla kroków działa w streamText (te dane zostają tam),
      // a do modelu w kolejnych wiadomościach wraca wyłącznie podpisany tekst (toModelMessages).
      // Lekcja 10, Warsztat 2 (filtr wyjścia): NIC nie idzie od razu do przeglądarki. Cała odpowiedź jest zbierana
      // w `pending`, sprawdzana filtrem i dopiero wtedy wysyłana (bez pisania na żywo – świadoma decyzja).
      type Chunk = Parameters<typeof writer.write>[0];
      const pending: Chunk[] = [];
      const emit = (chunk: Chunk) => {
        pending.push(chunk);
      };
      const flush = () => {
        for (const chunk of pending.splice(0)) writer.write(chunk);
      };
      const send = (chunk: AgentUIChunk) => emit(withoutProviderMetadata(chunk));
      // Źródło dodane przez serwer (np. link z Wikipedii) – te same zasady co dla wyszukiwania.
      const addSource = (url: string, rawTitle: string, sourceId: string, fromSearch: boolean): boolean => {
        const all = [...done.flatMap((s) => s.sources), ...step.sources];
        if (!isHttpUrl(url) || seenUrls.has(url) || all.length >= MAX_STREAM_SOURCES) return false;
        seenUrls.add(url);
        const title = rawTitle.trim().slice(0, 200);
        step.sources.push({ url, title });
        if (fromSearch) step.searchSources++;
        emit({ type: "source-url", sourceId, url, title });
        return true;
      };
      let hadError = false;
      let finishReason: string | undefined;
      let modelSteps = 0; // Standard: liczba wywołań modelu (rozpoczętych kroków)
      // 17.12: etap pracy – wysyłany OD RAZU (poza buforem `pending`), tylko klucz ze stałej listy, bez powtórzeń.
      let lastStage: AgentStage | null = null;
      const sendStage = (etap: AgentStage) => {
        if (etap === lastStage || req.signal.aborted) return;
        lastStage = etap;
        writer.write({ type: "data-etap", data: { etap }, transient: true });
      };
      // 17.12: pomiar czasu – narzędzia (od gotowych argumentów do wyniku) i kroki modelu.
      const toolStartedAt = new Map<string, number>();
      let toolsMs = 0;
      let searchMs = 0;
      // Pętla strumienia = cała praca z modelem (czekanie na odpowiedź modelu + pisanie + narzędzia).
      let loopStartedAt = 0;
      let loopMs = 0;
      const toolDone = (toolCallId: string) => {
        const started = toolStartedAt.get(toolCallId);
        if (started === undefined) return;
        toolStartedAt.delete(toolCallId);
        const ms = Date.now() - started;
        toolsMs += ms;
        if ((SEARCH_TOOL_NAMES as readonly string[]).includes(callNames.get(toolCallId) ?? "")) searchMs += ms;
      };
      const openTexts = new Set<string>();

      loopStartedAt = Date.now();
      sendStage("model");
      for await (const chunk of result.toUIMessageStream<AgentUIMessage>({
        sendSources: true,
        sendReasoning: false,
        sendFinish: false,
        // Szczegóły błędu tylko w logach serwera; przeglądarka dostaje komunikat po polsku.
        onError: (error) => {
          const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
          console.error(`[Amber] /api/agent chat – błąd modelu: ${details.slice(0, 500)}`);
          return AGENT_MESSAGES.providerError;
        },
      })) {
        switch (chunk.type) {
          case "text-start":
            step.textOrder.push(chunk.id);
            step.texts.set(chunk.id, "");
            openTexts.add(chunk.id);
            send(chunk);
            break;
          case "text-delta":
            step.texts.set(chunk.id, (step.texts.get(chunk.id) ?? "") + chunk.delta);
            send(chunk);
            break;
          case "source-url":
            // Tylko http/https, bez powtórzeń, najwyżej 6 (tak samo sprawdza historia).
            addSource(chunk.url, typeof chunk.title === "string" ? chunk.title : "", chunk.sourceId, true);
            break;
          case "tool-input-start":
          case "tool-input-available":
          case "tool-input-error":
            // Tylko znane narzędzia (inne części byłyby odrzucone przez kontrolę historii).
            if (!(AGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName) || chunk.dynamic) break;
            // Warstwa A: wywołanie ponad limit – bez części w przeglądarce i bez etykiety (nie zostało wykonane).
            if (!budget.admit(chunk.toolCallId, chunk.toolName)) break;
            if (!allowedCalls.has(chunk.toolCallId)) {
              allowedCalls.add(chunk.toolCallId);
              callNames.set(chunk.toolCallId, chunk.toolName);
              step.toolNames.push(chunk.toolName);
            }
            // Etap narzędzia – przy pierwszej części wywołania (start albo od razu gotowe argumenty).
            if (chunk.type !== "tool-input-error") sendStage(stageForTool(chunk.toolName));
            if (chunk.type === "tool-input-available") {
              callInputs.set(chunk.toolCallId, chunk.input);
              toolStartedAt.set(chunk.toolCallId, Date.now());
            }
            if (chunk.type === "tool-input-error") {
              results.push({ step: stepCount, name: chunk.toolName, input: chunk.input, kind: "inputError" });
            }
            send(chunk);
            break;
          case "tool-output-available":
            if (!allowedCalls.has(chunk.toolCallId)) break;
            toolDone(chunk.toolCallId);
            // Po wyniku narzędzia model od razu dostaje go z powrotem – etap „Przygotowuję odpowiedź…”.
            sendStage("model");
            send(chunk);
            results.push({
              step: stepCount,
              name: callNames.get(chunk.toolCallId) ?? "",
              input: callInputs.get(chunk.toolCallId),
              kind: "ok",
              output: chunk.output,
            });
            // Wikipedia: link do artykułu jako klikalne źródło pod odpowiedzią (tylko pl.wikipedia.org).
            if (callNames.get(chunk.toolCallId) === "wikipedia") {
              const out = chunk.output as { ok?: unknown; link?: unknown; tytul?: unknown } | null;
              if (out?.ok === true && typeof out.link === "string" && isWikipediaUrl(out.link)) {
                addSource(out.link, `Wikipedia: ${typeof out.tytul === "string" ? out.tytul : "artykuł"}`, `wiki-${chunk.toolCallId}`, false);
              }
            }
            break;
          case "tool-output-error":
            if (!allowedCalls.has(chunk.toolCallId)) break;
            toolDone(chunk.toolCallId);
            // Po wyniku narzędzia model od razu dostaje go z powrotem – etap „Przygotowuję odpowiedź…”.
            sendStage("model");
            send(chunk);
            results.push({ step: stepCount, name: callNames.get(chunk.toolCallId) ?? "", input: callInputs.get(chunk.toolCallId), kind: "error" });
            break;
          case "tool-input-delta":
          case "tool-output-denied":
            if (allowedCalls.has(chunk.toolCallId)) send(chunk);
            break;
          case "start-step":
            modelSteps++;
            sendStage("model");
            send(chunk);
            break;
          case "text-end":
            openTexts.delete(chunk.id);
            send(chunk);
            break;
          case "start":
          case "finish-step":
            send(chunk);
            break;
          case "abort":
            // Przekroczony limit 60 s: dalej serwer dopisze wynik częściowy (bez znacznika „abort” dla przeglądarki).
            if (!taskController.signal.aborted || req.signal.aborted) send(chunk);
            break;
          case "reset-step":
            step = newStep();
            send(chunk);
            break;
          case "error":
            hadError = true;
            send(chunk);
            break;
          case "finish":
            finishReason = chunk.finishReason;
            break;
          default:
            // reasoning, pliki, dokumenty, dane własne – nie trafiają do przeglądarki.
            break;
        }
        if (chunk.type === "finish-step") {
          done.push(step);
          step = newStep();
          stepCount++;
        }
      }
      done.push(step);
      loopMs = Date.now() - loopStartedAt;
      clearTimeout(taskTimer);
      // Przekroczony limit 60 s (a nie zamknięcie karty przez klienta).
      const timedOut = taskController.signal.aborted && !req.signal.aborted;

      // Lekcja 4, Warsztat 2 (Fast): przycisk „Stop” w przeglądarce przerywa zapytanie → req.signal przerywa model
      // i narzędzia. Połączenie jest już zamknięte, więc nic więcej nie wysyłamy – tylko wpis w logu serwera.
      if (req.signal.aborted) {
        log(`[Amber] /api/agent – przerwane przez użytkownika (kroki modelu: ${modelSteps}, wywołania narzędzi: ${guard.executed}, czas: ${elapsed()} ms)`);
      }
      // Bez podpisu, gdy odpowiedź jest niepełna (błąd lub przerwanie przez klienta) – takiej odpowiedzi nie da się użyć w historii.
      if ((hadError && !timedOut) || req.signal.aborted) {
        // Lekcja 10: także niepełna odpowiedź przechodzi przez filtr; zablokowana → tylko informacja o błędzie.
        const partial = done.map((s) => s.textOrder.map((id) => s.texts.get(id) ?? "").join("")).join("");
        if (!req.signal.aborted && deps.outputFilter && !deps.outputFilter(partial, "chat").ok) {
          for (const chunk of pending.splice(0)) if (chunk.type === "start" || chunk.type === "error") writer.write(chunk);
        } else {
          flush();
        }
        writer.write({ type: "finish", finishReason: "error" });
        return;
      }

      // „tool-calls” na końcu = model chciał dalej używać narzędzi, ale pętla doszła do limitu kroków.
      let finalReason = finishReason;
      if (!timedOut) {
        try {
          finalReason = (await result.finishReason) ?? finalReason;
        } catch {
          // brak informacji – zostaje wartość ze strumienia
        }
      }
      // Tekst przerwany w połowie (limit czasu) – zamykamy go, żeby przeglądarka zapisała go w całości.
      for (const id of openTexts) emit({ type: "text-end", id });
      const stepTexts = done.map((s) => s.textOrder.map((id) => s.texts.get(id) ?? "").join(""));
      const modelText = stepTexts.join("");
      const reachedLimit = !timedOut && finalReason === "tool-calls" && stepCount >= stepLimit;
      let replyText = modelText;
      if (timedOut) {
        // Limit 60 s: wynik częściowy wyłącznie z rzeczywistych wyników narzędzi.
        // Tekst przerwanego (nieukończonego) kroku nie opisuje wcześniejszych wyników – liczą się tylko ukończone kroki.
        const lastTextStep = stepTexts.reduce((last, t, i) => (i < stepCount && t.trim() ? i : last), -1);
        const searchedAfter = done.slice(Math.max(lastTextStep, 0)).some((s) => s.searchSources > 0);
        const summary = buildPartialSummary(
          taskTimeoutMessage(taskTimeoutMs),
          results.filter((r) => r.step >= lastTextStep),
          searchedAfter,
        );
        const limitText = (modelText.trim() ? "\n\n" : "") + summary;
        const id = "amber-time-limit";
        emit({ type: "text-start", id });
        emit({ type: "text-delta", id, delta: limitText });
        emit({ type: "text-end", id });
        replyText = modelText + limitText;
        finalReason = "stop";
        log(`[Amber] /api/agent – ${taskTimeoutMessage(taskTimeoutMs)} (podsumowanie: ${results.length} wyników).`);
      }
      if (reachedLimit) {
        // Wariant B: podsumowanie wyłącznie z rzeczywistych wyników; tylko to, czego model jeszcze nie napisał.
        const lastTextStep = stepTexts.reduce((last, t, i) => (t.trim() ? i : last), -1);
        const searchedAfter = done.slice(Math.max(lastTextStep, 0)).some((s) => s.searchSources > 0);
        const summary = buildStepLimitSummary(stepLimit, results.filter((r) => r.step >= lastTextStep), searchedAfter);
        const limitText = (modelText.trim() ? "\n\n" : "") + summary;
        const id = "amber-step-limit";
        emit({ type: "text-start", id });
        emit({ type: "text-delta", id, delta: limitText });
        emit({ type: "text-end", id });
        replyText = modelText + limitText;
        log(`[Amber] /api/agent – ${stepLimitMessage(stepLimit)} (podsumowanie: ${results.length} wyników).`);
      }
      // Lekcja 10, Warsztat 2 (filtr wyjścia): cała odpowiedź sprawdzona, zanim cokolwiek trafi do przeglądarki i bazy.
      sendStage("sprawdzanie");
      const outputCheck = deps.outputFilter ? deps.outputFilter(replyText, "chat") : { ok: true };
      const blocked = !outputCheck.ok;
      if (blocked) {
        log(`[Amber] /api/agent – filtr wyjścia zablokował odpowiedź (${outputCheck.reason ?? "?"}).`);
        await deps.onSecurityEvent?.(session, "zatrzymana odpowiedź", `czat: ${outputCheck.reason ?? "filtr wyjścia"}`);
        replyText = AGENT_MESSAGES.outputBlocked;
      }
      const sources = blocked ? [] : done.flatMap((s) => s.sources);
      // Lekcja 6 (Standard): źródła z bazy wiedzy użyte w odpowiedzi (tytuł, % podobieństwa, dokładny fragment).
      const knowledge = blocked ? [] : pickKnowledgeSources(
        replyText,
        results.filter((r) => r.name === "searchKnowledge" && r.kind === "ok").map((r) => r.output),
      );
      const called = new Set(done.flatMap((s) => s.toolNames));
      const searched = done.some((s) => s.searchSources > 0);
      const tools = blocked ? [] : LABEL_ORDER.filter((name) => (name === "wyszukiwanie" ? searched : called.has(name)));
      const fetchedAt = sources.length > 0 ? formatFetchedAt(now()) : "";
      let model = "";
      if (askedAboutImage) {
        const response = await result.response;
        model = typeof response?.modelId === "string" ? response.modelId.slice(0, 120) : "";
      }

      const sig = deps.history.signAgentChatTurn(
        historyKey,
        sessionId,
        [...turns, { role: "assistant", text: replyText }],
        { sources, fetchedAt, tools, model },
      );
      const stats: AgentStats = {
        kroki: modelSteps,
        narzedzia: guard.executed,
        czasMs: elapsed(),
        wyszukiwanieMs: searchMs,
        modelMs: Math.max(0, loopMs - toolsMs),
      };

      // Lekcja 5, Warsztat 2: zapis w bazie – raz, po zakończeniu odpowiedzi (nie każdy kawałek strumienia).
      // Błąd bazy nie psuje odpowiedzi: klient ją dostaje, szczegóły tylko w logu serwera.
      let savedConversationId: number | undefined;
      const store = deps.conversations?.() ?? null;
      if (store) {
        const generatedImage = !blocked && results.some(
          (r) => r.name === IMAGE_TOOL_NAME && r.kind === "ok" && (r.output as { ok?: unknown } | null)?.ok === true,
        );
        try {
          // Lekcja 10: odrzucone wiadomości (np. z kodem do alarmu) nie trafiają też do bazy.
          savedConversationId = await store.saveExchange({
            conversationId,
            turns: withoutRejectedTurns(turns, deps.findManipulation, deps.findAlarmSecret),
            replyText,
            generatedImage,
          });
          log(`[Amber] /api/agent – zapisano w bazie (rozmowa ${savedConversationId}).`);
          // Dla szybkich: nowa rozmowa → tytuł 3–5 słów od modelu, już po wysłaniu odpowiedzi (klient nie czeka).
          if (savedConversationId !== conversationId && deps.runAfterResponse) {
            const newId = savedConversationId;
            const lastAssistant = turns.map((turn) => turn.role).lastIndexOf("assistant");
            const firstUserText = turns.slice(lastAssistant + 1).find((turn) => turn.role === "user")?.text ?? "";
            const titleTask = async () => {
              const title = await store.autoTitle({ conversationId: newId, firstUserText, replyText, model: models.model });
              log(`[Amber] /api/agent – tytuł rozmowy ${newId}: ${title ? `„${title}”` : "bez zmian (zostaje początek pierwszej wiadomości)"}`);
            };
            try {
              deps.runAfterResponse(titleTask);
            } catch (error) {
              // Planowanie po odpowiedzi niedostępne – tytuł w tle (zapis rozmowy już się udał).
              const details = error instanceof Error ? error.message : String(error);
              console.warn(`[Amber] /api/agent – after() niedostępne (${details.slice(0, 120)}), tytuł w tle.`);
              void titleTask().catch(() => {});
            }
          }
        } catch (error) {
          const details = error instanceof Error ? error.message : String(error);
          console.error(`[Amber] /api/agent – nie zapisano rozmowy w bazie: ${details.slice(0, 300)}`);
        }
      }

      const metadata: AgentMetadata = {
        kind: "chat",
        sig,
        ...(fetchedAt ? { fetchedAt } : {}),
        ...(tools.length > 0 ? { tools } : {}),
        ...(model ? { model } : {}),
        stats,
        ...(savedConversationId !== undefined ? { conversationId: savedConversationId } : {}),
        ...(knowledge.length > 0 ? { knowledge } : {}),
      };

      if (sources.length > 0) log(`[Amber] /api/agent – źródła (${sources.length}): ${sources.map((s) => s.url).join(" | ")}`);
      if (tools.length > 0) log(`[Amber] /api/agent – użyte narzędzia: ${tools.join(", ")}`);
      if (knowledge.length > 0) log(`[Amber] /api/agent – źródła z bazy wiedzy: ${knowledge.map((k) => `${k.tytul} ${k.procent}%`).join(" | ")}`);
      if (askedAboutImage) log(`[Amber] /api/agent – zdjęcie przeanalizował model: ${model || "(brak w odpowiedzi API)"}`);
      log(`[Amber] /api/agent – kroki modelu: ${stats.kroki}, wywołania narzędzi: ${stats.narzedzia}, czas: ${stats.czasMs} ms (wyszukiwanie: ${stats.wyszukiwanieMs} ms, model: ${stats.modelMs} ms)`);

      if (blocked) {
        // Zamiast odpowiedzi (tekst, części narzędzi, źródła) – tylko komunikat. Niedozwolony tekst nie trafia na ekran.
        for (const chunk of pending.splice(0)) if (chunk.type === "start") writer.write(chunk);
        writer.write({ type: "text-start", id: "amber-blocked" });
        writer.write({ type: "text-delta", id: "amber-blocked", delta: AGENT_MESSAGES.outputBlocked });
        writer.write({ type: "text-end", id: "amber-blocked" });
      } else {
        flush();
      }
      writer.write({ type: "finish", finishReason: (finalReason as "stop") ?? "stop", messageMetadata: metadata });
    },
    onError: (error) => {
      const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.error(`[Amber] /api/agent chat – błąd strumienia: ${details.slice(0, 500)}`);
      return AGENT_MESSAGES.providerError;
    },
  });

  return createUIMessageStreamResponse({ stream });
}
