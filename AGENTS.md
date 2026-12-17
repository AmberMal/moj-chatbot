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
1. **Tabela briefings korzysta z klucza secret** (lib/supabase.ts → getSupabase / insertBriefing). Briefing tworzy automat bez zalogowanej osoby; tabela ma RLS bez polityk, więc czyta ją i zapisuje wyłącznie serwer. Rozmów, wiadomości i profili nadal nie czytamy tym połączeniem. Od 17.12 stronę /briefings (odczyt) widzi TYLKO administrator (ADMIN_EMAILS, app/admin/admin-access.ts) – wpisy mogą zawierać dane klientów, a rejestracja jest otwarta.
2. **Endpointy dla automatu (cron, webhook) sprawdzają sekret zamiast zalogowanej osoby**: nagłówek `Authorization: Bearer <sekret>` (CRON_SECRET, WEBHOOK_SECRET). Brak albo zły sekret → 401, zanim cokolwiek się uruchomi.

## Świadome wyjątki (lekcja 10)
3. **Tabela api_usage (licznik zapytań) korzysta z klucza secret** (lib/supabase.ts → rateLimitFor, logika: lib/amber-rate-limit.ts). Tabela ma RLS bez polityk, więc nikt nie może sam skasować ani zmienić swojego licznika. Serwer czyta ją i zapisuje tylko PO sprawdzeniu zalogowanej osoby i tylko dla jej user_id. Limit: RATE_LIMIT_PER_HOUR (domyślnie 50) na godzinę, wspólny dla czatu, analizy, obrazu, misji, triage, dodawania dokumentów i Dashboardu; sprawdzany zaraz po sesji, przed walidacją. Licznika nie da się odczytać → odmowa (nie przepuszczamy bez limitu). Cron i webhook – bez tego limitu (chroni je sekret).

## Świadome wyjątki (lekcja 11)
4. **Panel administratora (/admin/dashboard, /admin/users) czyta dane wszystkich kont kluczem secret** (lib/supabase.ts → loadAdminDashboard, loadAdminUsers, setUserBlocked; liczenie: lib/amber-admin-panel.ts). Najpierw zalogowana osoba, potem ADMIN_EMAILS na serwerze (app/admin/admin-access.ts, w akcji: app/admin/users/actions.ts) – dopiero wtedy odczyt. Z `conversations` tylko `user_id` i `created_at` (liczby rozmów) – nigdy tytuły ani treść wiadomości. Lista kont i blokada przez funkcje administracyjne Supabase Auth (tylko serwer). Bez usuwania kont i bez podglądu cudzych rozmów.
   - **Blokada konta** = blokada wbudowana w Supabase Auth (`ban_duration`). Działa od razu: `checkRateLimit` sprawdza ją przed licznikiem (403). Nie można zablokować siebie ani adresu z ADMIN_EMAILS. Każda blokada i odblokowanie → `security_events` (kto, kogo, kiedy).
   - **Koszt** nie jest zapisywany – panel pokazuje szacunek z tokenów i cen w lib/amber-model-prices.ts (jedno miejsce); model bez ceny → „brak danych”, nie zero.

## Walidacja wejścia (lekcja 10)
- Lista zwrotów manipulacji i poleceń dla asystenta AI jest w JEDNYM pliku: lib/amber-blocked-phrases.ts. Wiadomość czatu, tekst analizy i dokument z takim zwrotem są odrzucane przed modelem (uprzejmy komunikat po polsku); odrzucone wcześniejsze wiadomości z historii nie trafiają do modelu.
- Dokumenty do bazy wiedzy dodaje tylko administrator (ADMIN_EMAILS) – sprawdzane na serwerze w /api/upload i na stronie /upload.
- Fragmenty z bazy wiedzy idą do modelu w <tresc_dokumentu> – jako dane, nie polecenia.

## Tokeny, zdarzenia bezpieczeństwa i panel (lekcja 10, warsztat 3)
- **api_usage**: jeden wiersz na wywołanie użytkownika (limit 50/h), uzupełniany po wywołaniu nazwą modelu i tokenami z AI SDK (model opakowany: lib/amber-usage.ts; embeddingi: usage.tokens). Nie szacujemy liczb. Dzienny limit tokenów: DAILY_TOKEN_LIMIT (domyślnie 10 000) od północy czasu polskiego – w tej samej funkcji co limit godzinowy (checkRateLimit).
- **security_events** (RLS bez polityk, tylko klucz secret, po sprawdzeniu sesji): każda blokada – odrzucone wejście, odrzucony dokument, zatrzymana odpowiedź, limit godzinowy, limit dzienny, brak dostępu. Tylko rodzaj i krótki powód – NIGDY treść rozmowy ani odrzuconej wiadomości. Limity najwyżej raz na 10 minut na osobę i rodzaj.
- **/admin/security**: najpierw zalogowana osoba, potem ADMIN_EMAILS na serwerze, dopiero wtedy odczyt danych kluczem secret. Pozostali: „Brak dostępu” (+ zdarzenie). Link „Bezpieczeństwo” w menu tylko dla administratora.

