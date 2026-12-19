# NocoBase 3 — CRM intake and external webhook / Lifecycle bridge

## Cel

Dostarczyć wspólną, bezpieczną warstwę domenową CRM dla zgłoszeń pochodzących z różnych kanałów, bez tworzenia drugiego silnika automatyzacji. Ten zakres jest bazą dla:
- publicznego formularza ofertowego WWW (PR #59),
- segmentacji wiadomości Mail i tworzenia leadów (PR #60),
- kolejnych zaufanych callbacków z zewnętrznych systemów, tylko gdy mają rzeczywisty przypadek użycia.

Najważniejsza decyzja: w tym projekcie zewnętrzny HTTP callback nie jest wizualnym triggerem Workflow Webhook. W NocoBase 3 należy użyć własnej trasy HTTP i istniejącego `@nocobase/lifecycle` do kontrolowanych przejść stanów CRM.

## Ustalenia z dokumentacji i audytu repozytorium

### Różne pojęcia „Workflow”

1. **BPM / wizualny plugin `@nocobase/plugin-workflow`** jest opisany w indeksie pluginów NocoBase jako wbudowany i domyślnie aktywny w Community Edition+. Jest jednak osobnym pluginem, a nie tym samym co `@nocobase/lifecycle`.
2. **Trigger `Workflow: Webhook`** ma osobny pakiet `@nocobase/plugin-workflow-webhook`. Oficjalna karta pluginu podaje obsługę wersji `1.x` i `2.x`, brak wbudowania i wymóg Professional Edition+. Nie wolno zakładać jego zgodności z NocoBase 3.
3. **NocoBase 3 `@nocobase/lifecycle`** jest kodowo definiowaną maszyną stanów dla rekordów domenowych. Definicje określają stany i dozwolone przejścia. Dokumentacja NocoBase 3 pokazuje zewnętrzny callback: serwer weryfikuje podpis i format zdarzenia, pobiera konkretną definicję rekordu przez `runtime.boundLifecycle()`, a następnie wywołuje `runtime.fire()`. Przy tworzeniu rekordu używa się `runtime.create()`.

### Stan faktyczny tego repo

Audyt `main`:
- `package.json` wskazuje aplikację `3.0.0-beta.1` i ma zależność `@nocobase/lifecycle`.
- `server/plugins.ts` jest jawną listą pluginów serwerowych; nie importuje `@nocobase/plugin-workflow` ani `@nocobase/plugin-workflow-webhook`.
- `client/plugins.ts` również ma jawną listę; komentarz wyjaśnia, że plugin jest aktywny przez obecność na tej liście. Nie importuje `@nocobase/plugin-workflow` ani `@nocobase/plugin-workflow-webhook`.
- `server/providers/crm.ts` rejestruje `LifecycleRuntime` i lifecycle Opportunity oraz VAT.
- `server/lifecycles/opportunity.ts` definiuje pipeline Opportunity.
- `server/routes/workflows.ts` jest własnym API do zarządzania definicjami i wykonaniami Lifecycle; nie implementuje publicznego triggera Webhook ani wizualnego edytora BPM.

Wniosek: w aktualnym buildzie CRM nie ma zarejestrowanego wizualnego pluginu Workflow ani pluginu Webhook Trigger. Sam fakt, że ogólna dokumentacja NocoBase wymienia plugin Workflow, nie oznacza, że jest on częścią tego konkretnego bundla.

## Architektura docelowa

### Wspólna warstwa domenowa

Wydzielić z kontrolera CRM wspólną logikę do serwisu domenowego, z którego skorzystają endpoint WWW i obsługa Mail. Serwis nie ma być generycznym silnikiem workflow ani uniwersalnym event bus.

Minimalne operacje:
- utworzenie/dopasowanie kontaktu w granicach jawnych reguł deduplikacji;
- utworzenie Leada wraz z relacją klienta i metadanymi źródłowymi;
- konwersja zakwalifikowanego Leada do Opportunity;
- transakcyjne powiązanie Lead ↔ Opportunity;
- tworzenie Opportunity przez istniejący Lifecycle, nie przez zwykły CRUD.

Wspólna logika musi być wywoływalna z kontekstu użytkownika (obecne CRM UI) i z zaufanego kontekstu systemowego (publiczny intake / zintegrowane źródło). Nie obchodzić autoryzacji przez wystawienie ogólnego CRUD; kontekst systemowy ma być ograniczony do konkretnych operacji i pól.

### Zewnętrzny webhook / publiczny formularz WWW

Docelowy przepływ:

`Publiczna strona — backend`
→ `HTTPS POST do dedykowanej trasy CRM`
→ `weryfikacja podpisu + timestamp + event ID`
→ `Zod validation`
→ `idempotency / replay handling`
→ `wspólny serwis domenowy`
→ `transakcja Contact + Lead + relacja + Opportunity`
→ `HTTP 201 po commit`
→ `backend strony kończy submit i przekierowuje klienta na publiczne thank-you URL`.

Nie umieszczać sekretu, API key ani Basic Auth w JavaScript przeglądarki. Preferować serwer-serwer. Nie używać dowolnego `redirectUrl` z payloadu.

### HTTP contract

Dedykowana trasa, np. `POST /api/crm/intake/legal`, zarejestrowana w `server/routes/index.ts` przez `defineApiRoutes()`. Route używa `apiValidator('json', schema)` oraz ścisłego Zod schema.

Wymagane nagłówki po stronie serwer-serwer:
- `X-CRM-Event-Id`: stabilny identyfikator pojedynczego submitu;
- `X-CRM-Timestamp`: czas podpisanego żądania;
- `X-CRM-Signature`: HMAC-SHA256 obliczony po dokładnie ustalonym kanonicznym ciągu (timestamp + event ID + raw body).

Reguły:
- HTTPS wyłącznie;
- sekret pobierany z secrets/config po stronie serwera, z procedurą rotacji;
- stałoczasowe porównanie podpisu i ograniczone okno czasu;
- limit rozmiaru body i rate limit;
- allowlista pól i enumów; odrzucanie nieznanych pól;
- nie logować surowego body, e-maila, telefonu ani opisu sprawy;
- nie zwracać informacji, czy e-mail istnieje już w CRM.

Kontrakt odpowiedzi:
- `201`: nowe zgłoszenie zapisane i zatwierdzone; odpowiedź zawiera wyłącznie bezpieczne potwierdzenie.
- `200`: poprawne, identyczne ponowienie już obsłużonego `eventId`; bez tworzenia duplikatów.
- `400`: niepoprawne dane.
- `401`: brak lub błędny podpis / timestamp poza oknem.
- `409`: ten sam `eventId` z innym hashem payloadu albo konflikt domenowy wymagający rozstrzygnięcia.
- `429`: przekroczony limit.
- `5xx`: błąd przejściowy; backend strony nie pokazuje sukcesu i może bezpiecznie ponowić żądanie z tym samym event ID.

Dla idempotencji wykorzystać istniejące `executeIdempotentMutation()` z odrębnym, stałym principalem źródła zewnętrznego (np. `appName:external:website`) i operacją domenową, jeśli test potwierdzi, że zapisuje receipt trwale i prawidłowo izoluje źródła. Nie opierać replay protection wyłącznie na pamięci procesu. Jeżeli ten helper nie spełnia kontraktu dla zaufanego principalu bez sesji, dodać trwały receipt z unikalnym kluczem `source + eventId` i hashem payloadu. W obu wariantach ten sam identyfikator i inny payload musi być konfliktem.

### Lifecycle — zasady poprawnego użycia

- Tworzenie nowej Opportunity: `runtime.create('crmOpportunities', values, { actor, transaction })`. Lifecycle zapisuje stan początkowy, wiązanie definicji i historię utworzenia.
- Callback zmieniający stan już istniejącej Opportunity: najpierw zweryfikować nadawcę; następnie `runtime.boundLifecycle('crmOpportunities', opportunityId)`; następnie `runtime.fire(definition, opportunityId, transition, { actor: SYSTEM_ACTOR, input, requestId, transaction })`.
- `SYSTEM_ACTOR` identyfikuje aktora technicznego w historii Lifecycle; nie jest mechanizmem uwierzytelnienia i nie powinien być używany jako `ownerId`. Właściciel Lead/Opportunity musi wynikać z jawnej konfiguracji kolejki/przypisania.
- Nie zapisywać pola Opportunity `stage` bezpośrednio przez repository/CRUD.
- Nie używać `runtime.fire()` do utworzenia Opportunity; do tworzenia jest `runtime.create()`.
- Zewnętrzny `eventId` ma być trwałym `requestId` / kluczem idempotencji dla ponowionych callbacków.

### Transakcje i odpowiedź dla klienta

W tym repo używać transakcji serwerowej `database.transaction()` i przekazywać tę samą transakcję do `runtime.create()`. Nie zakładać dostępności wizualnego Workflow Database Transaction node — starsza dokumentacja klasycznego pluginu wskazuje ograniczenie Enterprise Edition+, a repo nie rejestruje pluginu Workflow.

HTTP sukces zwracać dopiero po commit. Nie używać trybu asynchronicznego, który potwierdza samo przyjęcie do kolejki przed utworzeniem Lead/Opportunity. Klient publicznej strony może zostać przekierowany dopiero po potwierdzonym wyniku.

### Mail

Mail to wewnętrzny kanał wejściowy. Nie dodawać drugiego webhooka i nie dublować listenera NocoBase Mail. Istniejący odbiornik wiadomości ma klasyfikować wiadomość i wywoływać wspólną domenową operację utworzenia Leada. Opportunity powstaje dopiero po jawnej kwalifikacji przez pracownika. Zwykła korespondencja pozostaje w Mail.

## Zakres tego branchu

1. Udokumentować i wdrożyć wspólny CRM intake/domain service.
2. Wydzielić bezpieczne operacje tworzenia Leada i konwersji do Opportunity z obecnego `server/routes/crm.ts`, zachowując istniejące polityki, walidację, transakcje, idempotencję i relacje.
3. Zapewnić jawny kontekst wykonania: signed-in user vs verified system source; nie tworzyć anonimowego CRUD.
4. Używać `LifecycleRuntime` zarejestrowanego w `server/providers/crm.ts`.
5. Nie dodawać pluginu `@nocobase/plugin-workflow-webhook` do NocoBase 3.
6. Nie tworzyć uniwersalnego event busa ani alternatywnego silnika BPM.
7. Dodać testy serwisu i współbieżności; endpoint formularza i integracja Mail należą do PR-ów potomnych.

## DoD

- [ ] Wspólna logika domenowa nie jest duplikowana w route'ach ani listenerach.
- [ ] Lead może być tworzony zarówno przez użytkownika CRM, jak i zaufane źródło systemowe z różnymi kontrolami dostępu.
- [ ] Opportunity jest tworzona przez `runtime.create()` i zawsze ma poprawny stan początkowy Lifecycle.
- [ ] Konwersja Lead → Opportunity pozostaje atomowa i odporna na wyścigi równoległych żądań.
- [ ] Klient/organizacja są powiązani przez `crmClientRelationships`; nie powstają fikcyjne firmy.
- [ ] `SYSTEM_ACTOR` nie jest używany do uwierzytelniania ani jako właściciel biznesowy rekordu.
- [ ] Retry tego samego zdarzenia nie duplikuje danych; ten sam klucz z innym payloadem jest odrzucany.
- [ ] Błąd dowolnego kroku transakcji wycofuje rekordy i relacje.
- [ ] Brak bezpośredniego zapisu pola `stage` Opportunity.
- [ ] Testy obejmują równoległą konwersję, idempotencję, rollback, private person i company/contact.
- [ ] Lint, typecheck, testy CRM i build przechodzą bez osłabiania istniejących testów.

## Referencje

- NocoBase 3 Workflow / Lifecycle: https://docs.nocobase.com/core/developing-apps/business-workflows/
- NocoBase 3 HTTP routes: https://docs.nocobase.com/core/developing-apps/apis-and-services/
- NocoBase 3 transactions: https://docs.nocobase.com/core/developing-apps/transactions-and-consistency/
- Workflow plugin index: https://docs.nocobase.com/plugins/@nocobase/plugin-workflow
- Workflow Webhook plugin index (supports 1.x / 2.x only): https://docs.nocobase.com/plugins/@nocobase/plugin-workflow-webhook
- Legacy Webhook trigger configuration (do not assume NocoBase 3 compatibility): https://nocode.docs.nocobase.com/workflow/triggers/webhook
