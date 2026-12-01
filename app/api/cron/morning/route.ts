import { createCronHandler } from "../../../../lib/amber-briefing";
import { getCrimeStats, getCurrency, getNews, getWeather } from "../../../../lib/amber-tools-api";
import { checkArea } from "../../../../lib/amber-tools";
import { getBriefingModel } from "../../../../lib/model";
import { findLatestCronBriefing, insertBriefing } from "../../../../lib/supabase";

// Lekcja 9: poranny briefing uruchamiany przez Vercel Cron (GET z nagłówkiem Authorization: Bearer CRON_SECRET).
// Harmonogram: vercel.json („0 5 * * *” = codziennie 5:00 UTC, czyli zimą 5:00 w Londynie, latem 6:00;
// plan Hobby uruchamia w ciągu tej godziny, najwyżej raz dziennie). Na czas zadania domowego 9 – codziennie
// (wcześniej W2 Dla szybkich: soboty „0 7 * * 6”; dni tygodnia cyframi: 0 = niedziela … 6 = sobota).
// NAJPIERW sekret – bez niego 401, zanim cokolwiek się uruchomi. Nic nie wysyła: zapis w tabeli briefings.
// Za każdym razem wykonanie od nowa (bez pamięci podręcznej) – route handlery GET w Next 16 nie są cache'owane
// domyślnie (node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md), a force-dynamic to potwierdza.
export const dynamic = "force-dynamic";
// Limit czasu jak w innych endpointach z modelem (misje).
export const maxDuration = 70;

export async function GET(req: Request) {
  const handle = createCronHandler({
    getSecret: () => process.env.CRON_SECRET,
    getEnv: () => process.env,
    // Wyzwalacz z nagłówka x-vercel-cron-schedule: „cron” z harmonogramu, „ręcznie” w innym wypadku.
    // Standard W2: drugi „cron” tego samego dnia nie tworzy kolejnego briefingu (ręczne – zawsze nowy).
    findLatestCron: () => findLatestCronBriefing(),
    buildDeps: () => {
      const model = getBriefingModel();
      if (!model) return null;
      return {
        model,
        getWeather: (miasto) => getWeather({ miasto }),
        getCurrency: (waluta) => getCurrency({ waluta }),
        getNews: (input) => getNews(input),
        // Dla szybkich: włamania w okolicy – narzędzie „przestępczość” z lekcji 4.
        getCrime: (kodPocztowy) => getCrimeStats({ kodPocztowy }, {}, { areaCheck: checkArea }),
        save: (row) => insertBriefing(row),
      };
    },
  });
  return handle(req);
}
