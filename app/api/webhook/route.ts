import { createWebhookHandler } from "../../../lib/amber-webhook";
import { briefingSummaryLine, formatBriefingTime } from "../../../lib/amber-briefing";
import { getBriefingModel } from "../../../lib/model";
import { findBriefingByEventId, insertWebhookReaction } from "../../../lib/supabase";

// Lekcja 9, Warsztat 3: webhook dla automatu (POST, nagłówek Authorization: Bearer WEBHOOK_SECRET).
// NAJPIERW sekret (bez niego 401, zanim przeczytamy treść i wywołamy model), potem kształt danych (inaczej 400).
// Reakcja to notatka dla człowieka – agent niczego nie wysyła. Zapis w tabeli briefings z wyzwalaczem „webhook”.
export const dynamic = "force-dynamic";
// Limit czasu jak w innych endpointach z modelem.
export const maxDuration = 70;

export async function POST(req: Request) {
  const handle = createWebhookHandler({
    getSecret: () => process.env.WEBHOOK_SECRET,
    getEnv: () => process.env,
    createModel: () => getBriefingModel(),
    // Dla szybkich: numer zdarzenia w event_id – powtórka nie tworzy drugiej reakcji (także dwa zdarzenia naraz).
    save: (row) => insertWebhookReaction(row),
    findByEventId: (eventId) => findBriefingByEventId(eventId),
    header: (iso) => `Reakcja na zdarzenie z ${formatBriefingTime(iso)}`,
    summaryLine: (iso) => briefingSummaryLine("webhook", "ok", iso),
  });
  return handle(req);
}
