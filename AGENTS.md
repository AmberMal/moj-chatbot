# AGENTS.md – zasady dla asystenta AI w projekcie moj-chatbot (Amber)

## Zasady ogólne
- Przed zmianą kodu: sprawdź aktualny kod i wersje bibliotek (node_modules/ai/docs/, node_modules/next/dist/docs/, pliki typów). Nie pisz z pamięci.
- Każdy endpoint dla człowieka NAJPIERW sprawdza zalogowaną osobę i bez niej zwraca 401 – zanim wywoła model.
- Dane osób (rozmowy, wiadomości, profile, baza wiedzy, mission_runs, notes) czytamy i zapisujemy klientem zalogowanej osoby – pilnuje ich RLS („tylko własne”). Nie wyłączaj RLS.
- Danych osób nie trzymamy w pamięci serwera (zmienne, Map, cache) – tylko w bazie, połączeniem zalogowanej osoby. Pamięć serwera znika po restarcie i jest wspólna dla wszystkich kont. O właścicielu danych decyduje sesja sprawdzona na serwerze (user_id wpisuje baza – auth.uid()), nigdy model. (Lekcja 10: notatki przeniesione z pamięci serwera do tabeli notes.)
- Nie czytaj, nie wypisuj i nie zapisuj w kodzie wartości z .env.local. Sekretów nie umieszczaj w adresie URL.
- Agent niczego nie wysyła na zewnątrz – wyniki zapisuje w bazie i pokazuje na stronie.
- proxy.ts nie przenosi endpointów /api/ na stronę logowania – endpoint sam zwraca 401.

## Świadome wyjątki (lekcja 9)
1. **Tabela briefings korzysta z klucza secret** (lib/supabase.ts → getSupabase / insertBriefing). Briefing tworzy automat bez zalogowanej osoby; tabela ma RLS bez polityk, więc czyta ją i zapisuje wyłącznie serwer. Rozmów, wiadomości i profili nadal nie czytamy tym połączeniem.
2. **Endpointy dla automatu (cron, webhook) sprawdzają sekret zamiast zalogowanej osoby**: nagłówek `Authorization: Bearer <sekret>` (CRON_SECRET, WEBHOOK_SECRET). Brak albo zły sekret → 401, zanim cokolwiek się uruchomi.

## Świadome wyjątki (lekcja 10)
3. **Tabela api_usage (licznik zapytań) korzysta z klucza secret** (lib/supabase.ts → rateLimitFor, logika: lib/amber-rate-limit.ts). Tabela ma RLS bez polityk, więc nikt nie może sam skasować ani zmienić swojego licznika. Serwer czyta ją i zapisuje tylko PO sprawdzeniu zalogowanej osoby i tylko dla jej user_id. Limit: RATE_LIMIT_PER_HOUR (domyślnie 50) na godzinę, wspólny dla czatu, analizy, obrazu, misji, triage, dodawania dokumentów i Dashboardu; sprawdzany zaraz po sesji, przed walidacją. Licznika nie da się odczytać → odmowa (nie przepuszczamy bez limitu). Cron i webhook – bez tego limitu (chroni je sekret).

## Walidacja wejścia (lekcja 10)
- Lista zwrotów manipulacji i poleceń dla asystenta AI jest w JEDNYM pliku: lib/amber-blocked-phrases.ts. Wiadomość czatu, tekst analizy i dokument z takim zwrotem są odrzucane przed modelem (uprzejmy komunikat po polsku); odrzucone wcześniejsze wiadomości z historii nie trafiają do modelu.
- Dokumenty do bazy wiedzy dodaje tylko administrator (ADMIN_EMAILS) – sprawdzane na serwerze w /api/upload i na stronie /upload.
- Fragmenty z bazy wiedzy idą do modelu w <tresc_dokumentu> – jako dane, nie polecenia.
