# Segmentacja poczty: zapytania ofertowe, Leads i zwykłe e-maile — DoD

## Cel i reguła biznesowa

Moduł Mail i proces pozyskiwania Leadów to dwie różne rzeczy. Nie każdy e-mail jest Leadem ani szansą sprzedaży. Klasyfikujemy intencję wiadomości, a nie sam fakt otrzymania e-maila.

- Zwykła korespondencja pozostaje w Mail i nie tworzy rekordu Lead ani Opportunity.
- E-mail będący rzeczywistym zapytaniem o usługę prawną może utworzyć Lead ze źródłem `email`.
- E-mail niejednoznaczny wymaga decyzji pracownika i nie może automatycznie tworzyć Opportunity.
- Dopiero zakwalifikowane zapytanie e-mailowe może zostać przekształcone w Opportunity przez istniejący proces Lead → Opportunity.

Publiczny formularz WWW z gałęzi `feat/public-legal-intake-to-opportunity` jest odrębnym, jednoznacznym kanałem „zapytania ofertowego”: jego poprawny submit tworzy Lead i Opportunity w ramach jednego zgłoszenia. Zwykła skrzynka nie może naśladować tego zachowania dla każdej otrzymanej wiadomości.

## Zakres implementacji

1. Zmapować realny przepływ NocoBase Mail → `crmLeadInboxSource` / `crm.mail-lead-captured` i ustalić, gdzie aktualnie powstaje Lead. Nie dodawać drugiego listenera i nie dublować mechanizmu synchronizacji.
2. Dodać rozróżnienie intencji: `offer_request`, `general_message`, `needs_review`. Kanał nadal jest osobnym polem, np. `intakeSource=email`.
3. Zasady:
   - `offer_request`: nadawca jednoznacznie pyta o poradę, wycenę, ofertę lub wykonanie konkretnej usługi prawnej. Utworzyć Lead ze źródłem `email`, referencją do wiadomości i stanem oczekującym na decyzję/kwalifikację.
   - `general_message`: odpowiedź w istniejącym wątku, newsletter, powiadomienie, faktura, korespondencja administracyjna lub inny e-mail bez intencji kupienia usługi. Pozostaje tylko w Mail.
   - `needs_review`: intencja jest niejasna. Pozostaje w Mail i trafia do kolejki „Wymaga kwalifikacji”; przed decyzją nie tworzyć Opportunity.
4. Opportunity dla zapytania pochodzącego z e-maila tworzyć dopiero po jawnej kwalifikacji przez pracownika. Użyć tej samej logiki domenowej Lead → Opportunity co w gałęzi formularza WWW, ale nie automatyzować konwersji niejednoznacznej wiadomości.
5. Zwykłe wiadomości nie pojawiają się w widoku Leads ani w pipeline Opportunity. Pozostają w module Mail.
6. Zachować `sourceMailAccountId`, `sourceMailMessageId`, nadawcę i datę odbioru. CRM przechowuje tylko metadane źródłowe i krótkie podsumowanie; surowa wiadomość i załączniki pozostają w Mail.
7. Idempotencja po parze `sourceMailAccountId + sourceMailMessageId`: ponowna synchronizacja tego samego maila nie tworzy duplikatów Lead. Dodać unikalność na poziomie bazy lub użyć trwałego mechanizmu receipt.
8. W UI Mail / Inbox wyświetlić trzy jasne stany: „Zapytanie ofertowe”, „Zwykła wiadomość”, „Wymaga kwalifikacji”. Nie mieszać tych etykiet ze stage Opportunity.
9. Ręczne akcje „Utwórz leada” / „Zakwalifikuj jako zapytanie ofertowe” wymagają potwierdzenia, respektują uprawnienia i zapisują wynik decyzji. Nie tworzyć Leada dla zwykłej wiadomości bez jawnej decyzji.
10. Nie klasyfikować wyłącznie po pojedynczych słowach-kluczach. Gdy włączony jest AI triage, obowiązuje sekcja „AI w Workflow”: background structured call Chat Agent z JSON Schema, minimalny oczyszczony kontekst i obowiązkowy fallback do `needs_review`.

## DoD — kryteria akceptacji

- [ ] Zwykły e-mail zostaje w Mail i nie tworzy Lead ani Opportunity.
- [ ] Jednoznaczne zapytanie o usługę prawną tworzy jeden Lead ze źródłem `email` i linkiem do wiadomości.
- [ ] Niejednoznaczny e-mail trafia do „Wymaga kwalifikacji” i nie tworzy Opportunity automatycznie.
- [ ] Klasyfikacja AI działa jako background structured call NocoBase 3 Chat Agent / Model service z JSON Schema; nie używa starego węzła Workflow AI z NocoBase 2.
- [ ] Klasyfikator korzysta z serwerowego Background Structured Call, nie tworzy konwersacji przez `/api/agents/conversations` i nie używa Coding Agent/Runner.
- [ ] Model Service typu `chat` jest skonfigurowany w runtime; brak konfiguracji prowadzi do `needs_review`.
- [ ] Implementacja używa wyłącznie publicznego API/typów zainstalowanej wersji Agents pluginu; bez zgadywania sygnatur i bez prywatnych importów.
- [ ] Niepoprawny wynik, timeout, niski confidence lub brak modelu kończy się `needs_review`, nigdy auto-Lead.
- [ ] AI classifier nie ma narzędzi zapisu CRM ani bezpośredniego dostępu do SQL/Repository.
- [ ] Surowa treść maila, załączniki, adresy e-mail i szczegóły spraw prawnych nie trafiają do modelu; jeżeli nie można przygotować bezpiecznego inputu, następuje ręczna kwalifikacja.
- [ ] Testy udowadniają, że canary PII i dane sprawy nie pojawiają się w payloadach, odpowiedzi, logach i audycie modelu.
- [ ] Opportunity dla e-maila powstaje dopiero po jawnej kwalifikacji.
- [ ] Zgłoszenie z publicznego formularza WWW nadal tworzy Opportunity zgodnie z DoD gałęzi formularza; zwykły e-mail nie jest traktowany jak formularz.
- [ ] Odpowiedź w istniejącym wątku nie tworzy kolejnego Leada.
- [ ] Ponowne przetworzenie tej samej wiadomości nie duplikuje Lead/Opportunity.
- [ ] Utworzenie Lead i konwersja do Opportunity korzystają ze wspólnego serwisu domenowego z PR #61.
- [ ] Opportunity powstaje przez Lifecycle; żadna ścieżka nie zapisuje `stage` bezpośrednio.
- [ ] Surowa treść i załączniki pozostają w Mail; CRM nie otrzymuje ich kopii.
- [ ] UI rozdziela „Zapytanie ofertowe”, „Zwykła wiadomość” i „Wymaga kwalifikacji”.
- [ ] Ręczna kwalifikacja i odrzucenie działają zgodnie z uprawnieniami i zapisują wynik decyzji.
- [ ] Realtime Mail i Inbox nie tworzą podwójnych powiadomień ani rekordów.
- [ ] Testy obejmują ofertowy, zwykły, niejednoznaczny e-mail, odpowiedź w wątku, duplikat webhooka i brak uprawnień.
- [ ] Playwright E2E potwierdza rozdzielenie Mail, Leads i Opportunities.
- [ ] TypeScript, lint, testy CRM i build przechodzą bez wyłączania ani osłabiania testów.

## AI w Workflow — właściwy mechanizm NocoBase 3

Nie implementować tego przy użyciu wizualnego `AI Employee Node` ani `LLM Node` znanych z dokumentacji NocoBase 2.x. Tamte strony są pod `nocode.docs.nocobase.com`; nie są kontraktem API dla projektu 3.0 beta. NocoBase 3 opisuje inny podział:

- **Business Workflow** w Core to `@nocobase/lifecycle`: kodowa definicja stanów, przejść, warunków, efektów i historii procesu. To nie jest wizualny edytor węzłów.
- **Agents / Chat Agent** z `@nocobase/app-plugin-agents` obsługuje model API, narzędzia biznesowe i wywołania w tle ze ścisłym JSON Schema. Oficjalny przewodnik NocoBase 3 pokazuje background structured calls wewnątrz serwerowych procesów biznesowych, m.in. do klasyfikacji zgłoszeń i wyciągania pól.
- **JobExecutor** uruchamia klasyfikację asynchronicznie, bez blokowania synchronizacji skrzynki. Lifecycle przechowuje stan procesu i kontroluje dozwolone przejścia. Nie wysyłać długiego requestu LLM wewnątrz transakcji tworzącej rekord.

Referencje NocoBase 3:
- Workflow / Lifecycle: https://docs.nocobase.com/core/developing-apps/business-workflows/
- Online Agents, w tym background structured calls: https://docs.nocobase.com/manual/agent/online-agent/
- Agents plugin / API modelu i narzędzi: https://docs.nocobase.com/core/using-plugins/agents-and-knowledge/agents/
- Background jobs: https://docs.nocobase.com/core/developing-apps/background-tasks/

### Konkretna integracja Chat Agent — background call, nie interaktywny chat

To ma być wywołanie modelu wykonywane po stronie serwera bez udziału użytkownika. Nie implementować klasyfikacji przez otwarcie lub tworzenie zwykłej konwersacji czatu.

**Konfiguracja runtime**
- W NocoBase skonfigurować w `System settings → AI → Model services` aktywny Model Service oraz model typu `chat`. Klucz API i ustawienia dostawcy są konfiguracją środowiska, nie kodem ani sekretem w repo.
- Zależność `@nocobase/app-plugin-agents` jest już rejestrowana po stronie serwera i klienta. To nie oznacza jeszcze, że w danym środowisku istnieje skonfigurowany Model Service.
- Przy starcie/wywołaniu sprawdzić dostępność modelu. Brak lub błąd konfiguracji ma dawać `needs_review`, a nie blokować synchronizację Mail.

**Właściwy kanał wykonania**
- Uruchamiać Background Structured Call przez serwerowy Chat Agent / Model Service, a zadanie zlecać przez JobExecutor. Wykonanie jest ciche: nie wymaga sesji użytkownika ani interaktywnego panelu chat.
- Nie używać `POST /api/agents/conversations` jako mechanizmu klasyfikacji. Ten endpoint jest częścią przepływu tworzenia konwersacji Online Agent; nie jest zamiennikiem background structured call.
- Nie używać Coding Agent, Runner, Machine Agent ani CLI do klasyfikacji semantycznej poczty. Te mechanizmy służą do zadań wykonywanych przez narzędzie na podłączonym runtime.
- Nie wykonywać wywołania modelu wewnątrz transakcji zapisu/synchronizacji wiadomości. Najpierw trwały receipt i enqueue job, potem wywołanie modelu, walidacja wyniku i dopiero deterministyczna decyzja domenowa.

**Kontrakt wyniku**
Model ma zwrócić dokładnie obiekt zgodny ze schematem (bez dodatkowych pól i bez tekstowego uzasadnienia):

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["classification", "confidence", "reasonCode"],
  "properties": {
    "classification": {
      "type": "string",
      "enum": ["offer_request", "general_message", "needs_review"]
    },
    "confidence": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "reasonCode": {
      "type": "string",
      "enum": [
        "new_legal_service",
        "existing_matter",
        "billing_or_admin",
        "newsletter_or_notification",
        "unclear"
      ]
    }
  }
}
```

Serwer musi ponownie zwalidować obiekt (Zod lub równoważny walidator), niezależnie od deklarowanego JSON Schema modelu. Próg confidence ma być konfigurowalny po stronie serwera; poniżej progu wynik jest `needs_review`. Nie przechowywać ani nie wyświetlać swobodnego uzasadnienia AI.

**Nie zgadywać API**
Dokumentacja NocoBase 3 opisuje możliwość Background Structured Calls, ale nie publikuje w tej sekcji stabilnej sygnatury wywołania dla aplikacji. Implementujący ma przed użyciem sprawdzić dokładnie zainstalowaną wersję `@nocobase/app-plugin-agents` (`2.0.0-beta.29` w obecnym `package.json`), skill pluginu, publiczne eksporty i typy `.d.ts`. Zbudować jeden wąski adapter serwerowy dla klasyfikatora. Nie wymyślać nazw metod, nie importować prywatnych ścieżek pluginu i nie opierać wdrożenia na wewnętrznych endpointach. Jeżeli bieżąca wersja pluginu nie udostępnia publicznego kontraktu Background Structured Call, zatrzymać implementację tego adaptera i zgłosić brak kompatybilnego API zamiast obchodzić go bezpośrednim SDK lub endpointem czatu.

**Minimalne uprawnienia**
Chat Agent w tym zadaniu nie otrzymuje CRM business tools. Nie rejestrować mu narzędzi odczytu ani zapisu Lead/Opportunity, nie przyznawać dostępu do SQL/Repository. Wynik modelu jest tylko sugestią klasyfikacji; tylko kod backendu i wspólny CRM domain service mogą utworzyć Lead. Opportunity nadal wymaga kwalifikacji pracownika.

**Testy mechanizmu**
- test kontraktowy adaptera potwierdza użycie Background Structured Call i właściwego Model Service, a nie endpointu konwersacji;
- test potwierdza brak CRM tools w scope klasyfikatora;
- testy pokrywają brak Model Service, niedostępny model, timeout, invalid JSON, dodatkowe pole, confidence poniżej progu i ponowne dostarczenie joba;
- test integracyjny potwierdza, że błąd AI nie tworzy Lead/Opportunity, a wiadomość trafia do `needs_review`;
- test sprawdza, że do adaptera nie trafiają surowe body, załączniki, dane kontaktowe ani szczegóły sprawy.

### Docelowy przebieg AI triage

1. Native Mail synchronizuje przychodzącą wiadomość. Zidentyfikować rzeczywisty punkt integracji z mail sync; nie zakładać, że `crmLeads/captureMail` jest eventem przychodzącej wiadomości.
2. Utworzyć/odszukać trwały rekord przetworzenia wiadomości (unikalność: `accountId + messageId`) ze stanem `pending`. Nie tworzyć jeszcze Leada.
3. Zlecić JobExecutorowi wywołanie serwerowego Chat Agent / Model service w trybie background structured call. Nie używać Coding Agent / Runner do klasyfikacji wiadomości.
4. Model dostaje wyłącznie minimalny, jawnie dopuszczony i oczyszczony kontekst. Nie przekazywać surowej wiadomości, całych wątków, załączników, danych kontaktowych ani szczegółów sprawy prawnej. Nie zakładać, że AI Data Privacy Guard automatycznie sanitizuje dowolny tekst z Mail: jego polityki obejmują zarejestrowane ścieżki odczytu CRM/agent tools, a surowy tekst przekazany bezpośrednio do modelu trzeba zabezpieczyć osobno.
5. Oczekiwany wynik ma być wyłącznie strukturalny, bez swobodnego uzasadnienia mogącego powtórzyć dane:
   - `classification`: `offer_request` | `general_message` | `needs_review`
   - `confidence`: liczba 0–1
   - `reasonCode`: ograniczony enum, np. `new_legal_service` | `existing_matter` | `billing_or_admin` | `newsletter_or_notification` | `unclear`
6. Walidować odpowiedź ponownie po stronie serwera przez Zod. Niepoprawny JSON, timeout, brak modelu, odmowa lub niski confidence => `needs_review`; nigdy nie zakładać `offer_request` na podstawie błędu.
7. Deterministyczny kod, nie AI, wykonuje konsekwencje:
   - `offer_request` powyżej konfigurowalnego progu confidence => utworzyć jeden Lead przez wspólny CRM domain service, źródło `email`, referencja do wiadomości;
   - `general_message` => pozostawić w Mail, bez Lead;
   - `needs_review` => kolejka kwalifikacji, bez automatycznego Lead/Opportunity.
8. Opportunity powstaje dopiero po jawnej kwalifikacji pracownika. AI nie może wywoływać narzędzi tworzenia, edycji ani konwersji Lead/Opportunity w tym procesie.
9. Zachować identyfikator model service/model, wersję promptu/schema, confidence, reasonCode, status wykonania, czasy i hash wejścia do audytu. Nie zapisywać surowego promptu, body maila ani PII w logach/audycie.

### Prywatność i uprawnienia — obowiązkowe ograniczenia

- Repo już rejestruje `@nocobase/app-plugin-agents` po stronie klienta i serwera oraz plugin `app-plugin-ai-data-privacy-guard`.
- Guard ma zasadę default-deny dla kolekcji/pól, redaguje m.in. e-mail, telefon, adres, NIP i numery PESEL-podobne, a odczyty agenta łączy z uprawnieniami bieżącego użytkownika. Nie gwarantuje jednak bezpieczeństwa dowolnego tekstu przekazanego bezpośrednio do modelu.
- Klasyfikator nie potrzebuje narzędzi CRM: nie przypisywać mu `crm.leads/create`, `crm.opportunities/create`, edycji, usuwania ani ogólnego SQL/Repository.
- Chat Agent wymaga skonfigurowanego w runtime model service i dozwolonego modelu. Sama zależność w `package.json` nie zapewnia klucza ani konfiguracji produkcyjnej.
- Jeżeli nie da się bezpiecznie przygotować treści do klasyfikacji bez ujawniania danych osobowych lub tajemnicy sprawy, nie wysyłać jej do AI — kierować wiadomość do `needs_review`.

### Stan obecny w repozytorium (audyt main)

- `server/routes/crm.ts` ma `POST /crmLeads/captureMail`. Endpoint jest akcją użytkownika dla konkretnej wiadomości Inbox, weryfikuje dostęp do konta i folderu Inbox, a następnie natychmiast tworzy Lead z tematu/nadawcy. Nie jest to automatyczny trigger przychodzącej wiadomości i obecnie nie klasyfikuje intencji.
- Ten endpoint musi pozostać bezpieczną ręczną akcją albo zostać rozdzielony od automatycznej klasyfikacji. Nie wolno tworzyć Leada przed wynikiem triage, jeżeli zamierzonym zachowaniem jest wykluczenie zwykłych maili.
- `server/providers/crm.ts` rejestruje dostępne Agent actions. Klasyfikacja ma działać w odrębnym, zawężonym scope bez praw zapisu CRM.
- AI Data Privacy Guard nie może być pominięty przez nowy tool czy bezpośrednie przekazanie body.


## Miejsca integracji do zweryfikowania przed kodowaniem

- `client/inbox/crm-lead.tsx` — renderer i kolejka decyzji Lead.
- `server/routes/crm.ts` — istniejące `crmLeads/captureMail` jest ręczną akcją tworzenia Lead; ustalić rzeczywisty hook synchronizacji Mail przed automatyzacją.
- `server/providers/crm.ts` — Agent actions i Lifecycle runtime.
- `packages/app-plugin-ai-data-privacy-guard/` — obowiązkowa granica redakcji; sprawdzić, czy input mailowy przechodzi przez wspierany guard path.
- integracja NocoBase Mail i producent zdarzenia `crm.mail-lead-captured` — ustalić faktyczne miejsce przechwytywania przed modyfikacją.
- `server/crm-resources.ts` — uprawnienia pól i akcji.
- testy Mail, CRM i Playwright.

## Zależność i kolejność PR

Ten branch jest niezależnym potomkiem `feat/crm-intake-lifecycle-bridge` (PR #61), tak samo jak publiczny formularz (PR #59). Nie zależy od implementacji strony WWW ani PR #59; oba kanały korzystają ze wspólnego serwisu domenowego. Po scaleniu PR #61 oba PR-y potomne można przestawić na `main`.

## Poza zakresem

Budowa nowego klienta poczty, automatyczne zamienianie każdej wiadomości na Lead, kopiowanie całych wiadomości do CRM, automatyczne wysyłanie odpowiedzi, tworzenie sprawy prawnej (Legal Matter).
