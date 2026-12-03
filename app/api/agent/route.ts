import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { after } from "next/server";
import type { ToolSet } from "ai";
import { getApiSession } from "../../../lib/auth";
import { createWebSearchTool } from "../../../lib/model";
import {
  AMBER_ANALYZE_INSTRUCTIONS,
  AMBER_COMPANY_FACTS,
  AMBER_CHAT_INSTRUCTIONS,
  AMBER_CHAT_INSTRUCTIONS_DEV,
} from "../../../lib/amber-instructions";
import { generateAmberOutput } from "../../../lib/amber-output";
import { checkArea, informacjeOUrzadzeniu, sprawdzObszar } from "../../../lib/amber-tools";
import { createDiagnosticsTool, createNotesTool, czas, kalkulator } from "../../../lib/amber-tools-local";
import {
  createCrimeTool,
  createCurrencyTool,
  createHolidaysTool,
  createWeatherTool,
  createWikipediaTool,
} from "../../../lib/amber-tools-api";
import { IMAGE_MODEL_ID, createImageTool } from "../../../lib/amber-image";
import {
  MAX_USER_MESSAGE_CHARS,
  checkChatHistory,
  deriveHistoryKey,
  historySessionId,
  signAgentChatTurn,
} from "../../../lib/amber-history";
import { createAgentHandler } from "../../../lib/amber-agent";
import { createUserStores, logSecurityEvent, rateLimitFor } from "../../../lib/supabase";
import { findAlarmSecret, findManipulation } from "../../../lib/amber-blocked-phrases";
import { createOutputFilter } from "../../../lib/amber-output-filter";
import { withUsageRecording } from "../../../lib/amber-usage";
import type { UsageRecorder } from "../../../lib/amber-rate-limit";
import { createSupabaseServerClient } from "../../../lib/supabase-auth/server";
import { createProfileTool, profileInstructions } from "../../../lib/amber-profile";

// Warsztat 3: jeden endpoint, dwa tryby (mode=chat, mode=analyze). Logika: lib/amber-agent.ts.
// Ten plik działa tylko na serwerze – klucz API nie trafia do przeglądarki.
// Diagnostyka tylko w środowisku testowym (`npm run dev`). Po `npm run build` (także na Vercelu) NODE_ENV = "production".
const DEV_DIAGNOSTICS = process.env.NODE_ENV === "development";

// Lekcja 10, Warsztat 2 (filtr wyjścia): wszystkie instrukcje agenta, które trafiają do modelu (czat, analiza).
// Odpowiedź / zapis ze znacznikiem LABA-TEST-01 albo fragmentem tych instrukcji (> 80 znaków, bez przykładów) jest blokowany.
// Osobny filtr dla każdego trybu: odpowiedź czatu porównujemy z instrukcją czatu, wynik analizy – z instrukcją analizy.
// W analizie pomijamy „Informacje o firmie” (AMBER_COMPANY_FACTS): to publiczne fakty dla klientów, te same co w bazie
// wiedzy (Cennik, FAQ) – inaczej filtr blokowałby zwykłe odpowiedzi z cenami. Znacznik sprawdzany jest zawsze.
const chatOutputFilter = createOutputFilter([AMBER_CHAT_INSTRUCTIONS, AMBER_CHAT_INSTRUCTIONS_DEV]);
const analyzeOutputFilter = createOutputFilter([AMBER_ANALYZE_INSTRUCTIONS.replace(AMBER_COMPANY_FACTS, "")]);
const outputFilter = (text: string, mode: "chat" | "analyze") => (mode === "analyze" ? analyzeOutputFilter : chatOutputFilter)(text);
// Notatki i profil zapisuje agent w czacie → filtr czatu.
const isBlockedOutput = (text: string) => !chatOutputFilter(text).ok;

export async function POST(req: Request) {
  // Lekcja 7, Warsztat 2: rozmowy i profil – klientem zalogowanej osoby (sesja z ciasteczek, RLS).
  // Samo utworzenie klienta nie czyta bazy; pierwsze zapytanie do bazy dopiero po sprawdzeniu sesji (getSession).
  const userStores = createUserStores(await createSupabaseServerClient());
  const handle = createAgentHandler({
    // 1. Zalogowana osoba – sprawdzana jako pierwsza (zweryfikowana sesja Supabase; bez niej 401).
    getSession: () => getApiSession(),
    // 2. Model i narzędzia – dopiero po sprawdzeniu sesji.
    createModels: ({ session, usage }) => {
      const apiKey = process.env.OPENROUTER_API_KEY;
      const modelId = process.env.OPENROUTER_MODEL;
      if (!apiKey || !modelId) return null;
      const openrouter = createOpenRouter({ apiKey });

      // Lekcja 10: zapis notatki / profilu zatrzymany przez filtr wyjścia → także ślad w security_events.
      const blockedWrite = (what: string) => (text: string) => {
        const blocked = isBlockedOutput(text);
        if (blocked) void logSecurityEvent(session, "zatrzymana odpowiedź", `zapis: ${what} (filtr wyjścia)`);
        return blocked;
      };
      // Lekcja 10: wiersz api_usage obrazu (osobne zapytanie w limicie).
      let imageUsage: UsageRecorder | undefined;
      // Generowanie obrazu: osobny klient, który odczytuje pole "model" z odpowiedzi API (jeśli API je poda).
      let apiImageModel: string | undefined;
      const imageProvider = createOpenRouter({
        apiKey,
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          try {
            const data: unknown = await response.clone().json();
            const model = (data as { model?: unknown } | null)?.model;
            if (typeof model === "string" && model.length > 0) apiImageModel = model;
          } catch {
            // odpowiedź bez JSON – zostaje identyfikator z metadanych AI SDK
          }
          return response;
        },
      });

      const tools: ToolSet = {
        web_search: createWebSearchTool(openrouter),
        sprawdzObszar,
        informacjeOUrzadzeniu,
        generujObraz: createImageTool({
          model: imageProvider.imageModel(IMAGE_MODEL_ID),
          apiModelId: () => apiImageModel,
          // Lekcja 10: obraz z narzędzia agenta liczy się w limicie jako osobne zapytanie („obraz”).
          beforeGenerate: async () => {
            const limit = await rateLimitFor("obraz")(session);
            if (!limit.ok) return limit.message;
            imageUsage = limit.usage;
            return null;
          },
          // Lekcja 10, Warsztat 3: model i tokeny obrazu w jego wierszu api_usage („obraz”).
          afterGenerate: async (u) => {
            await imageUsage?.add(u);
          },
        }),
        // Lekcja 4: osiem narzędzi pomocniczych ("czas" zastępuje dawne "aktualnyCzas").
        pogoda: createWeatherTool(),
        waluty: createCurrencyTool(),
        swieta: createHolidaysTool(),
        wikipedia: createWikipediaTool(),
        // Lekcja 4, Warsztat 1 (Fast): statystyki zgłoszeń policji; obszar działania liczy ta sama funkcja co sprawdzObszar.
        przestepczosc: createCrimeTool({}, { areaCheck: checkArea }),
        kalkulator,
        czas,
        // Lekcja 10: notatki w bazie (tabela notes) połączeniem zalogowanej osoby – właściciela wyznacza sesja, nie model.
        notatki: createNotesTool(userStores.notes, blockedWrite("notatka")),
      };
      // Lekcja 5, Warsztat 3: zapis faktów o kliencie w user_profiles (tylko gdy Supabase jest skonfigurowany).
      const profileStore = userStores.profile;
      if (profileStore) tools.zapiszProfil = createProfileTool(profileStore, blockedWrite("profil"));
      // Lekcja 6, Warsztat 3: wyszukiwanie w bazie wiedzy (embedding pytania + match_chunks w Supabase).
      const searchKnowledgeTool = userStores.searchKnowledgeTool;
      if (searchKnowledgeTool) tools.searchKnowledge = searchKnowledgeTool;
      if (DEV_DIAGNOSTICS) {
        // Tylko przy npm run dev. Zwraca „konfiguracja kompletna: tak/nie” – bez nazw zmiennych i wartości.
        tools.diagnostyka = createDiagnosticsTool({ env: process.env });
      }
      // Lekcja 10, Warsztat 3: model opakowany rejestrem tokenów – każdy krok rozmowy (i tytuł rozmowy) w api_usage.
      return { model: withUsageRecording(openrouter(modelId), usage), tools };
    },
    instructions: { chat: DEV_DIAGNOSTICS ? AMBER_CHAT_INSTRUCTIONS_DEV : AMBER_CHAT_INSTRUCTIONS, analyze: AMBER_ANALYZE_INSTRUCTIONS },
    // Identyfikator w podpisach historii i w notatkach = identyfikator zalogowanej osoby.
    history: { deriveHistoryKey, sessionIdFromToken: historySessionId, checkChatHistory, signAgentChatTurn },
    generateAmberOutput,
    maxTextChars: MAX_USER_MESSAGE_CHARS,
    // Lekcja 10, Warsztat 2: wspólny limit zapytań (api_usage, klucz secret po sprawdzeniu sesji).
    rateLimit: (session, endpoint) => rateLimitFor(endpoint)(session),
    // Lekcja 10: walidacja wejścia – lista zwrotów w lib/amber-blocked-phrases.ts.
    findManipulation,
    // Lekcja 10 (Dla szybkich): kodów / PIN-ów / haseł do alarmu nie przyjmujemy w czacie.
    findAlarmSecret,
    // Lekcja 10, Warsztat 3: blokady wejścia i wyjścia do security_events (bez treści wiadomości).
    onSecurityEvent: (session, kind, reason) => logSecurityEvent(session, kind, reason),
    // Lekcja 10: filtr wyjścia – czat i analiza (cała odpowiedź sprawdzana przed wysłaniem).
    outputFilter,
    // Lekcja 5, Warsztat 2: zapis rozmów w Supabase (po sprawdzeniu sesji i po zakończeniu odpowiedzi).
    conversations: () => userStores.conversations,
    // Lekcja 5, Warsztat 3: profil klienta jako dane w instrukcjach (przed każdą odpowiedzią).
    profileInstructions: async () => {
      const store = userStores.profile;
      return store ? profileInstructions(await store.load()) : "";
    },
    // Dla szybkich: tytuł nowej rozmowy od modelu – po wysłaniu odpowiedzi (after z Next.js; błąd tylko w logu).
    runAfterResponse: (task) =>
      after(async () => {
        try {
          await task();
        } catch (error) {
          const details = error instanceof Error ? error.message : String(error);
          console.error(`[Amber] /api/agent – tytuł rozmowy nie zapisany: ${details.slice(0, 300)}`);
        }
      }),
  });
  return handle(req);
}
