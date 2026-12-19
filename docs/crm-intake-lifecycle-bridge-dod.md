# NocoBase 3 — CRM intake and external webhook / Lifecycle bridge

## Cel

Dostarczyć wspólną, bezpieczną warstwę domenową CRM dla zgłoszeń pochodzących z różnych kanałów, bez tworzenia drugiego silnika automatyzacji. Ten zakres jest bazą dla:
- publicznego formularza ofertowego WWW (PR #59),
- segmentacji wiadomości Mail i tworzenia leadów (PR #60),
- kolejnych zaufanych callbacków z zewnętrznych systemów, tylko gdy mają rzeczywisty przypadek użycia.

Najważniejsza decyzja: w tym projekcie zewnętrzny HTTP callback nie jest wizualnym triggerem Workflow Webhook. W NocoBase 3 należy użyć własnej trasy HTTP i istniejącego `@nocobase/lifecycle` do kontrolowanych przejść stanów CRM.

## Ustalenia z dokumentacji i audytu repozytorium

### Workflow w NocoBase 3 — rozdzielenie pojęć

W dokumentacji NocoBase 3 termin **Workflow** oznacza proces biznesowy oparty na maszynie stanów. Reguły stanów, przejść, warunków, efektów i historii deklaruje się w kodzie przez `@nocobase/lifecycle`; aplikacja dostarcza storage, API i UI. To jest mechanizm właściwy dla pipeline Opportunity w tym CRM.

Nie zakładać, że wizualny edytor węzłów znany z klasycznego NocoBase 2.x jest tym samym API co Lifecycle. Osobny pakiet klasycznego `@nocobase/plugin-workflow-webhook` ma własny zakres kompatybilności; nie dodawać go ani nie opierać NocoBase 3 intake na jego starych instrukcjach.

W praktyce w tym repo:
- nową Opportunity tworzy `runtime.create()`, które zapisuje initial state, binding definicji i historię utworzenia;
- zmianę stanu istniejącego rekordu wykonuje `runtime.fire()` po pobraniu konkretnej definicji przez `runtime.boundLifecycle()`;
- zewnętrzna trasa HTTP jest zwykłą trasą aplikacji NocoBase, a nie triggerem starego Workflow Webhook;
- zadania oczekujące / długie wykonuje `JobExecutor`; Lifecycle odpowiada za stan i dozwolone przejścia, a nie za utrzymywanie procesu w pamięci.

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

Dedykowana trasa deklarowana jako `router.post('/crm/intake/legal', ...)` w module zwracanym przez `defineApiRoutes()`, a następnie rejestrowana w tablicy `server/routes/index.ts`. Pełna ścieżka HTTP bez dodatkowego base path to `POST /api/crm/intake/legal`; prefix `/api` i application subpath dodaje framework. Nie wpisywać `/api` do ścieżki route i nie hardkodować hosta ani deployment prefix. JSON walidować przez `apiValidator('json', schema)`, ale podpis HMAC weryfikować na dokładnych bajtach raw body przed parsowaniem JSON.

Wymagane nagłówki po stronie serwer-serwer:
- `X-CRM-Event-Id`: stabilny identyfikator pojedynczego submitu;
- `X-CRM-Timestamp`: czas podpisanego żądania;
- `X-CRM-Signature`: HMAC-SHA256 obliczony po dokładnie ustalonym kanonicznym ciągu (timestamp + event ID + raw body).

Reguły:
- Route contribution nie uwierzytelnia ani nie autoryzuje automatycznie. Jawnie zdefiniować granicę dostępu: ten dedykowany endpoint przyjmuje wyłącznie poprawnie podpisane żądania z backendu strony; nie nadawać anonimowego dostępu do ogólnego CRUD.
- Zweryfikować middleware i kolejność parsowania: limit body → odczyt raw bytes dokładnie raz → HMAC/timestamp/event ID verification → dopiero JSON parse i Zod validation. Nie podpisywać ponownie `JSON.stringify(parsedBody)`, bo to nie są oryginalne bajty.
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

### Transakcje, retry i skutki uboczne — wymagania implementacyjne

- Wspólny domain service przyjmuje jawny kontekst wywołania (zweryfikowane źródło / zalogowany użytkownik), dane biznesowe i połączenie transakcyjne. Nie przechowuje request/user/transaction w polach singletonu ServiceProvider.
- Wewnątrz `database.transaction(async tx => ...)` wszystkie odczyty i zapisy używają `tx.repository(...)`; nie wolno używać repozytoriów pobranych z zewnętrznego `databaseManager` ani uchwytów uzyskanych przed transakcją. Każdy zapis Lead, Contact, relacji i Lifecycle musi należeć do tej samej transakcji. Aktualny kod CRM już przekazuje `transaction: tx` do `runtime.create()`; adapter nowego serwisu ma zachować ten wzorzec i potwierdzić typy z zainstalowanego `@nocobase/lifecycle@0.1.0-beta.7`.
- `afterCommit()` może uruchomić invalidation / enqueue, ale błąd callbacku nie cofa commita. Każdy wymagany efekt zewnętrzny lub gwarantowana praca po zapisie musi mieć trwały rekord pending/outbox zapisany w tej samej transakcji i retry przez JobExecutor. Nie wysyłać HTTP ani e-maila wewnątrz transakcji.
- JobExecutor otrzymuje wyłącznie serializowalny JSON: identyfikatory, source, eventId, wersję schematu i inne niezbędne techniczne metadane. Nie przekazywać instancji request, transakcji, funkcji ani surowych obiektów domenowych. Worker pobiera dane przez własne połączenie i ponownie sprawdza stan/ownership.
- Idempotencja obejmuje zarówno samą mutację, jak i zlecenie efektu. Unikalny receipt/outbox musi chronić przed równoległym retry i ponownym enqueue; stan wykonania nie może być trzymany tylko w pamięci procesu.

### Lifecycle — wersjonowanie i storage

- Każda definicja Lifecycle ma stabilne `name`, wspólny dla procesu `key`, dodatni `version`, jawne `collection` i zgodne pola `definitionField` / `versionField`. Dla obecnego `crmOpportunities` zachować kolekcję i semantykę istniejącej wersji; sprawdzić wymagany kształt definicji względem publicznych typów zainstalowanego `@nocobase/lifecycle@0.1.0-beta.7`.
- Wszystkie wersje jednego `key` muszą współdzielić collection oraz pola state/definition/version. Nie zmieniać zachowania już scalonej wersji Lifecycle in-place: zmiany stanów, przejść, guardów lub efektów wymagają nowej wersji, stare rekordy nadal muszą być obsługiwane przez starą definicję.
- Lifecycle nie wykonuje migracji automatycznie. Zapewnić migracje kolekcji/kolumn i indeksów wymaganych przez rekordy, historię przejść, effect runs i idempotencję; zachować zgodność ze starymi rekordami i sprawdzić, że `CrmProvider.start()` nie kończy pracy z brakującymi tabelami `lifecycleEffectRuns`.
- Każdy entry point tworzący Opportunity jawnie wskazuje konkretną definicję Lifecycle; nie polega na implicit latest. W przejściach używać `boundLifecycle`, stałego `requestId` dla retry oraz `expect.version` przy operacjach zależnych od aktualnej wersji. Po stronie HTTP weryfikować nadawcę przed użyciem `SYSTEM_ACTOR`; ten aktor jest wyłącznie wpisem audytowym Lifecycle, nigdy uwierzytelnieniem ani `ownerId`.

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
- [ ] Wszystkie operacje w transakcji używają tego samego connection/transaction; nie używają repozytoriów zewnętrznego DatabaseManager.
- [ ] Zewnętrzny endpoint HMAC weryfikuje raw body przed JSON parsing; route declaration nie zawiera prefiksu `/api`.
- [ ] Dostęp do route jest jawnie ograniczony do poprawnie podpisanego źródła zewnętrznego; brak anonimowego CRUD.
- [ ] Wymagane skutki uboczne mają trwały outbox/pending record; `afterCommit` nie jest traktowany jako gwarantowana dostawa.
- [ ] Lifecycle ma stabilne `key`, `name`, `version`, jawne `collection` i zgodne pola binding/version; migracje obejmują tabele historii i effect runs.
- [ ] Retry używa stałego requestId, a konkurencyjne przejścia sprawdzają expected version.
- [ ] Testy obejmują brak tabel Lifecycle, błędy callbacków afterCommit, awarię workera, ponowienie joba i kolizję receipt z innym payloadem.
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

## Dodatkowe referencje NocoBase 3 — sprawdzone przy aktualizacji

- Workflow / Lifecycle: https://docs.nocobase.com/core/developing-apps/business-workflows/
- Routes and request context: https://docs.nocobase.com/core/framework/http/routes/
- Transactions: https://docs.nocobase.com/core/framework/database/transactions/
- Background jobs: https://docs.nocobase.com/core/developing-apps/background-tasks/

Ten dokument jest kontraktem DoD. Nie oznacza, że wspólny serwis domenowy został już zaimplementowany; implementacja musi przejść kryteria i testy powyżej.