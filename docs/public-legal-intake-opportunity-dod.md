# Publiczna strona WWW: formularz zapytania ofertowego → CRM Lead + Opportunity — DoD

## Bezwzględne założenie produktu

To jest formularz umieszczony na PUBLICZNEJ stronie internetowej kancelarii. Widzi go klient/odwiedzający bez logowania. Nie jest to formularz w panelu NocoBase ani wewnętrzny ekran CRM.

Przepływ klienta:
1. Klient otwiera publiczną stronę z formularzem.
2. Wypełnia dane kontaktowe i trzy grupy pytań kwalifikacyjnych opisane niżej.
3. Naciska „Prześlij”.
4. System zapisuje zgłoszenie w CRM.
5. Po potwierdzonym zapisie klient zostaje przekierowany na publiczną stronę potwierdzenia, np. `/dziekujemy-za-zapytanie`. Nie trafia do panelu CRM i nie widzi wewnętrznego ID ani danych CRM.

Nie realizować tego jako widoku dostępnego wyłącznie po zalogowaniu. Nie mylić publicznej strony formularza z CRM Inbox.

## Decyzja biznesowa i model CRM

Wysłanie tego formularza oznacza jawne zapytanie ofertowe o usługę prawną, a nie zwykłą wiadomość kontaktową. Dlatego poprawny submit tworzy atomowo:
- Contact (albo dopasowuje istniejący kontakt według bezpiecznej, znormalizowanej identyfikacji),
- Lead ze źródłem `website` i typem `offer_request`,
- Opportunity powiązaną z Leadem i klientem.

Lead pozostaje rekordem pozyskania i kwalifikacji źródłowej; Opportunity jest szansą sprzedaży widoczną w istniejącym pipeline. Lead ma zachować link do Opportunity przez istniejące `convertedOpportunityId` / `convertedAt` i status `converted`, zgodnie z istniejącą semantyką konwersji. Opportunity startuje przez istniejący lifecycle na etapie `new`. Nie tworzyć osobnego pipeline'u i nie zapisywać pola `stage` bezpośrednio.

Użyć istniejących kolekcji `crmLeads`, `crmContacts`, `crmCompanies`, `crmClientRelationships`, `crmOpportunities`. Bez drugiej warstwy danych i bez nowego CRM.

## Publiczny UI formularza — widoczny dla klienta

Zaimplementować na publicznej stronie kancelarii formularz zgodny z załączonym wzorem: ciemne tło, nagłówek „Dziękuję za zainteresowanie usługami prawnymi”, krótki wstęp i trzy grupy zamkniętych pytań. UI ma być responsywny i działać na telefonie oraz desktopie.

Wymagane pytania i polskie etykiety:

1. „Jaką kategorią usług są Państwo zainteresowani?” — wielokrotny wybór:
   - „Poradą prawną / Analizą dokumentów” → `legal_advice_document_review`
   - „Przygotowaniem umowy/pisma/wniosku” → `contract_letter_application`
   - „Pełną reprezentacją sądową / prowadzeniem sprawy” → `court_representation`

2. „W jakim obszarze potrzebna jest pomoc, w przypadku braku pewności, proszę wybrać najbardziej zbliżony” — pojedynczy wybór:
   - „Sprawa firmy z firmą (np. umowy, faktury, windykacja, niewykonanie usługi)” → `business`
   - „Sprawa prywatna (np. alimenty, spadek, najem, odszkodowanie)” → `private`

3. „Jakie jest termin działania w Twojej sprawie, do kiedy trzeba to rozwiązać?” — pojedynczy wybór:
   - „Poniżej 7 dni” → `under_7_days`
   - „7–30 dni” → `7_to_30_days`
   - „Nie wiem / Najpierw potrzebuję porady” → `unknown`

Wszystkie trzy pytania są wymagane. Pierwsze pytanie dopuszcza wiele odpowiedzi, ale co najmniej jedną. Zachować dane kontaktowe klienta (imię, nazwisko i e-mail; telefon opcjonalnie) w tym samym formularzu lub istniejącym kroku formularza. Jeżeli publiczna strona zbiera je już wcześniej, przekazać je do tego samego submitu — nie tworzyć drugiego niezależnego zgłoszenia.

Przycisk: „PRZEŚLIJ”. W trakcie wysyłania blokować wielokrotne kliknięcie i pokazać stan ładowania. Błędy walidacji mają być czytelne i widoczne na stronie, bez utraty już wpisanych odpowiedzi.

## Redirect po wysłaniu

- Redirect uruchamia się dopiero po potwierdzonym zapisie Lead + Opportunity.
- Klient trafia na publiczny URL potwierdzenia skonfigurowany po stronie serwera/konfiguracji strony, np. `/dziekujemy-za-zapytanie`.
- Strona potwierdzenia ma informować, że zgłoszenie zostało przyjęte i kancelaria skontaktuje się z klientem; nie obiecywać konkretnego czasu odpowiedzi, jeśli nie jest skonfigurowany.
- Nie umieszczać e-maila, telefonu, treści sprawy ani wewnętrznych identyfikatorów w query string.
- Nie przyjmować dowolnego parametru `redirectUrl` z przeglądarki; chronić przed open redirect.
- Przy błędzie zapisu klient zostaje na formularzu z komunikatem błędu; nie może zobaczyć ekranu sukcesu.

## Mapowanie pól do CRM

| Publiczny formularz | Kolekcja / pole CRM | Uwagi |
|---|---|---|
| Rodzaje usług (multi-select) | `crmLeads.serviceCategories` | Tablica enumów, wszystkie zaznaczenia |
| Obszar sprawy | `crmLeads.matterArea` | `business` / `private` |
| Pilność | `crmLeads.urgency` | `under_7_days` / `7_to_30_days` / `unknown` |
| Rodzaj zgłoszenia | `crmLeads.intakeKind` | zawsze `offer_request` dla tego formularza |
| Źródło zgłoszenia | `crmLeads.intakeSource` | zawsze `website` |
| Imię i nazwisko | `crmContacts.firstName`, `lastName` | kontakt klienta |
| E-mail | `crmContacts.email` | wymagany kontakt |
| Telefon | `crmContacts.phone` | opcjonalny |
| Krótkie podsumowanie (jeżeli formularz zawiera opis) | `crmLeads.intakeSummary` | minimalne podsumowanie, bez dokumentów |
| Oczekiwany rezultat | `crmLeads.requestedOutcome` | krótki cel zgłoszenia |

Dodać migrację dla pól kwalifikacyjnych, jeśli nie istnieją. Pola mają być możliwe do filtrowania w Leads. Na widoku Opportunity pokazać kwalifikację pochodzącą z powiązanego Leada; nie utrzymywać dwóch niezależnych kopii tych samych odpowiedzi.

Nie tworzyć firmy na podstawie samego wyboru „Sprawa firmy z firmą”. Jeżeli formularz zbiera nazwę firmy, utworzyć/dopasować firmę zgodnie z istniejącym modelem; w przeciwnym razie poprawny jest kontakt bez firmy — istniejący CRM dopuszcza klientów prywatnych i kontakty bez przypisanej organizacji.

## Integracja HTTP i Lifecycle w NocoBase 3 — obowiązujący wzorzec

Nie implementować tego jako starego wizualnego triggera `Workflow: Webhook`.

Rozróżnienie potwierdzone dokumentacją i audytem repo:
- `@nocobase/plugin-workflow` to osobny plugin BPM/no-code. Oficjalny indeks opisuje go jako built-in/default-enabled w Community Edition+, ale w tym repo nie ma go na jawnych listach `client/plugins.ts` i `server/plugins.ts`.
- `@nocobase/plugin-workflow-webhook` (trigger HTTP) jest osobnym pluginem; jego oficjalna karta podaje wsparcie `1.x` i `2.x`, Professional Edition+, nie NocoBase 3. Nie dodawać go do tego projektu 3.0 beta.
- NocoBase 3 udostępnia `@nocobase/lifecycle` do kontrolowanych procesów stanów. W repo działa już `LifecycleRuntime` i definicja Opportunity.

**Zewnętrzne żądanie z formularza to webhook w sensie HTTP, ale odbiera je własna trasa CRM, nie stary Workflow Webhook Trigger.**

Docelowy przepływ serwer-serwer:
`backend publicznej strony` → `POST /api/crm/intake/legal` → weryfikacja podpisu / walidacja / idempotencja → wspólny CRM intake service → jedna transakcja → HTTP `201` → strona kończy submit i przekierowuje klienta na publiczne podziękowanie.

Nie umieszczać sekretu, API key ani Basic Auth w JavaScript przeglądarki. Frontend klienta wysyła formularz do backendu strony; dopiero backend strony uwierzytelnia się do CRM. Trasa ma być dedykowana do intake, bez anonimowego dostępu do ogólnego CRUD.

**Lifecycle dla Opportunity:**
- tworzenie nowej szansy: `runtime.create('crmOpportunities', values, { actor, transaction })`; to zapisuje stan początkowy `new`, wiązanie definicji i historię utworzenia;
- zmiana stanu istniejącej szansy przez callback: `runtime.boundLifecycle('crmOpportunities', id)` i `runtime.fire(definition, id, transition, { actor: SYSTEM_ACTOR, input, requestId, transaction })`;
- `SYSTEM_ACTOR` oznacza aktora technicznego w historii Lifecycle, nie uwierzytelnia nadawcy i nie jest `ownerId`. Właściciela rekordu ustala jawna reguła przypisania;
- nigdy nie zapisywać pola Opportunity `stage` zwykłym CRUD/repository.

Wspólna logika Lead → Opportunity ma być wydzielona do serwisu domenowego w branchu bazowym `feat/crm-intake-lifecycle-bridge`. Formularz i Mail nie mogą implementować konwersji oddzielnie. Szczegóły kontraktu HTTP, podpisu, aktora systemowego, transakcji i replay protection są opisane w `docs/crm-intake-lifecycle-bridge-dod.md`.

Nie używać trybu asynchronicznego, który potwierdza samo przyjęcie do kolejki przed zapisaniem CRM. Klient może zobaczyć sukces i wykonać redirect dopiero po commit transakcji.

## Wymagania wykonawcze NocoBase 3 dla publicznej trasy

- W `server/routes/index.ts` dodać nową route contribution do istniejącej tablicy. W module zwracanym przez `defineApiRoutes()` ścieżka ma być względna `/crm/intake/legal`, bez ręcznego `/api`; framework dodaje API prefix oraz application base path.
- Kolejność bezpieczeństwa: limit rozmiaru requestu → pobranie raw body bytes → weryfikacja `X-CRM-Event-Id`, timestamp, key id (gdy rotacja) i HMAC → sprawdzenie okna replay → JSON parse → strict Zod validation → domenowa transakcja. Nie wyliczać HMAC z obiektu po `JSON.parse` ani z `JSON.stringify()`.
- Kontrakt podpisu musi być jednoznaczny: wersja podpisu + key id + timestamp + event ID + dokładne raw body bytes. Użyć stałoczasowego porównania; nie logować ani nie zwracać wartości podpisu, raw body ani wrażliwych pól.
- Zewnętrzna trasa jest publiczna wyłącznie na poziomie transportu. Uwierzytelnieniem jest poprawny HMAC i rotowalny sekret serwer-serwer. Wyłączyć ją spod wymogu cookie/session jedynie na tej jednej ścieżce; pozostałe endpointy i repository routes nadal wymagają istniejących polityk.
- Nie wykonywać lookupów CRM ani tworzenia rekordów przed zakończeniem walidacji podpisu i payloadu. Nie zwracać contactId, leadId, opportunityId, statusu dopasowania ani informacji, czy e-mail istnieje.
- Nie używać redirectu zwracanego z CRM. Redirect jest odpowiedzialnością backendu strony po odpowiedzi 201/200; target strony podziękowania pozostaje allowlistowaną konfiguracją po stronie publicznej aplikacji.

## Model danych — jawnie uwzględnić brakujące pola

Audyt aktualnego `main` wykazał, że pola Lead `intakeSource`, `intakeSummary`, `requestedOutcome` i `prospectStatus` istnieją już w aktualnym modelu, natomiast `intakeKind`, `serviceCategories`, `matterArea` i `urgency` nie występują w aktualnej liście pól CRM. PR musi dostarczyć migrację i rejestrację tych pól, nie zakładać, że sam payload API je zapisze.

Dla każdego nowego pola zapewnić: definicję kolekcji, typ i enum walidowany po stronie serwera, migrację forward/backward zgodną ze strategią repo, uprawnienia create/read/filter, wybór i prezentację w Leads oraz testy query/filter. Dla tablicy `serviceCategories` wybrać typ przechowywania zgodny ze wszystkimi obsługiwanymi przez aplikację dialects; sprawdzić rzeczywistą obsługę filtrowania tablic w SQLite/PostgreSQL/MySQL/MSSQL/Oracle, albo zastosować normalizację relacyjną, jeśli nie ma jednego przenośnego wzorca. Nie deklarować filtrowalności bez testu na wspieranych bazach.

### Deduplikacja i ownership kontaktu

- Dopasowywać istniejący Contact wyłącznie po dokładnym, znormalizowanym e-mailu (trim + normalizacja case zgodna z przyjętą polityką), nie po nazwisku ani podobieństwie.
- Gdy istnieje więcej niż jeden kandydat albo występuje konflikt company/contact, nie scalać automatycznie; zachować zgłoszenie do ręcznego rozwiązania w ramach polityki CRM.
- Aktualizować wyłącznie jawnie dozwolone puste pola. Nie nadpisywać istniejących danych, ownerId, firmy ani danych prawnych na podstawie anonimowego formularza.
- Wybór `business` nie jest dowodem tożsamości przedsiębiorstwa i sam w sobie nie tworzy Company. Kontakt bez Company jest poprawnym klientem prywatnym/nieustaloną organizacją.
- `ownerId` Lead/Opportunity musi pochodzić z jawnej reguły przypisania serwerowego. `SYSTEM_ACTOR` jest aktorem historii Lifecycle, nie właścicielem.

### Dane i prywatność

- Jeśli istnieje pole wolnego tekstu `intakeSummary` lub `requestedOutcome`, ograniczyć długość, walidować typ, nie przyjmować załączników w tym endpointcie i nie przekazywać tych treści do AI. Odrzucać pola nieznane przez `strictObject`.
- Nie zbierać PESEL, dokumentów ani kategorii danych szczególnych przez formularz. Komunikat prywatności i podstawa przetwarzania należą do publicznej strony; nie jest to zastępowane walidacją CRM.
- Idempotency receipt i Contact + Lead + relacja + Opportunity muszą być w tym samym spójnym procesie zapisu. Retry tego samego eventId i tego samego payloadu zwraca bezpieczne potwierdzenie; inny hash payloadu zwraca 409.
- Wszystkie repository reads/writes w transakcji używają connection z callbacku transakcji. Nie używać repozytoriów pobranych poza transakcją. Nie umieszczać `afterCommit` jako jedynego trwałego mechanizmu enqueue; obowiązkowe skutki uboczne mają mieć pending/outbox zapisany transakcyjnie.

## API i backend CRM

1. Dodać dedykowaną trasę deklarowaną jako `router.post('/crm/intake/legal', ...)` w module `defineApiRoutes()`, zarejestrowanym w tablicy `server/routes/index.ts`. Framework montuje ją pod `/api`, więc pełna ścieżka bez application subpath to `POST /api/crm/intake/legal`. Route contribution nie uwierzytelnia ani nie autoryzuje automatycznie: endpoint nie wymaga sesji CRM, ale musi jawnie wymagać poprawnego HMAC z backendu strony; nie wolno rozszerzyć tego wyjątku na ogólny CRUD. HMAC weryfikować na raw request bytes przed parsowaniem JSON; dopiero potem `apiValidator('json', strictZodSchema)`. Nie hardkodować hosta ani application base path.
2. Przyjmować tylko kontrakt formularza, dane kontaktowe i stabilny `eventId`. Wymagane nagłówki, kanoniczny podpis i okno czasowe zgodnie z branch bazowym. Nie dopuszczać dowolnych pól ownership, stage, status ani redirect.
3. Po walidacji wykonać idempotentną operację z principalem źródła zewnętrznego. Retry z tym samym eventId i identycznym payloadem zwraca to samo bezpieczne potwierdzenie; ten sam eventId z innym payloadem jest konfliktem.
4. Cały zapis Contact, Lead, relacji klienta i Opportunity odbywa się w jednej transakcji. Błąd dowolnego kroku wycofuje wszystkie rekordy.
5. Lead ma zachować `intakeSource=website`, `intakeKind=offer_request`, kwalifikację, krótki `intakeSummary` i `requestedOutcome`. Nowe pola wymagają migracji, indeksów i uprawnień CRM.
6. Utworzyć Opportunity przez `runtime.create()` z aktorem technicznym Lifecycle i jawnie skonfigurowanym `ownerId`; nie ustawiać `stage` przez zwykły create/update. Powiązać Lead przez `convertedOpportunityId`, `convertedAt`, `prospectStatus=converted` i `crmClientRelationships` zgodnie z istniejącymi regułami.
7. Logikę zapisu i konwersji wywołać z serwisu domenowego z branchu `feat/crm-intake-lifecycle-bridge`. Nie kopiować implementacji z obecnej trasy `/crmLeads/:id/convert`; wydzielić wspólny serwis i zachować odrębne kontrole dla user/system.
8. Odpowiedź `201` dopiero po zatwierdzeniu transakcji. Zwrócić tylko `accepted: true` i publiczny, nieprzewidywalny reference token, jeżeli strona rzeczywiście go potrzebuje. Nie zwracać ID rekordów CRM, danych klienta ani istnienia kontaktu.
9. Backend publicznej strony po `201` kończy submit i kieruje przeglądarkę do skonfigurowanej strony podziękowania. To strona WWW odpowiada za redirect, nie NocoBase CRM.

## Bezpieczeństwo i prywatność

- Backend strony → CRM serwer-serwer po HTTPS; HMAC-SHA256 z `X-CRM-Event-Id`, `X-CRM-Timestamp`, `X-CRM-Signature`; sekret tylko po stronie serwera i możliwość rotacji.
- Stałoczasowe porównanie podpisu, ograniczone okno czasowe, limit body i rate limit. Publiczny endpoint nie może być otwartym proxy ani anonimowym CRUD.
- Honeypot/CAPTCHA na publicznym formularzu; CAPTCHA nie zastępuje podpisu backendu strony.
- Trwała idempotencja i ochrona przed replay. Nie trzymać event ID wyłącznie w pamięci procesu.
- Deduplikacja kontaktu po znormalizowanym e-mailu. Nie ujawniać, czy e-mail istnieje w CRM, i nie scalać osób po podobieństwie nazwisk.
- Nie aktualizować istniejącego kontaktu bez ograniczeń; tylko jawnie dozwolone pola i zasady uzupełniania pustych wartości.
- Nie zbierać PESEL, dokumentów ani danych szczególnych przez ten formularz. Nie przesyłać PII ani treści sprawy do AI.
- Informacja o przetwarzaniu danych i polityka prywatności są częścią publicznej strony.

## Odpowiedzialność repozytorium i integracja strony

Repozytorium `nocobase-crm` zawiera panel CRM, backend i dokumentację, ale nie należy zakładać, że zawiera kod publicznej strony kancelarii. W ramach tego repozytorium należy dostarczyć endpoint, zapis CRM, testy i kontrakt integracyjny. Kod widocznej dla klientów strony formularza oraz strony potwierdzenia musi zostać wdrożony w repozytorium publicznej strony (jeśli jest osobne) albo w jej publicznym frontendzie, nigdy w chronionym CRM workspace.

Nie oznaczać zadania jako w pełni zakończonego, dopóki publiczny formularz na stronie rzeczywiście wywołuje endpoint, zapisuje rekordy w CRM i wykonuje redirect do strony potwierdzenia. Jeżeli repozytorium strony nie jest dostępne, zgłosić tę zależność — nie udawać, że UI klienta zostało wdrożone.

## DoD — kryteria akceptacji

- [ ] Anonimowy odwiedzający może otworzyć formularz na publicznej stronie bez logowania do CRM.
- [ ] Publiczna strona pokazuje dokładnie trzy grupy pytań z polskimi etykietami i właściwym typem wyboru.
- [ ] Formularz ma dane kontaktowe i poprawne walidacje.
- [ ] Po poprawnym submit powstają dokładnie jeden Contact, jeden Lead i jedna Opportunity.
- [ ] Lead ma `intakeSource=website`, `intakeKind=offer_request` oraz odpowiedzi na wszystkie trzy pytania.
- [ ] Opportunity jest widoczna w istniejącym pipeline na etapie `new` i wskazuje klienta; Lead wskazuje Opportunity.
- [ ] Kwalifikacja jest widoczna i filtrowalna w Leads, a także dostępna z poziomu Opportunity.
- [ ] Poprawny submit kończy się przekierowaniem klienta na publiczną stronę podziękowania; nie na CRM.
- [ ] Błąd walidacji lub zapisu nie przekierowuje na stronę sukcesu i nie gubi danych formularza.
- [ ] Podwójne wysłanie i retry nie tworzą duplikatów.
- [ ] Awaria dowolnego kroku transakcji wycofuje wszystkie rekordy.
- [ ] Endpoint publiczny nie ujawnia danych CRM ani istnienia kontaktów.
- [ ] Route deklaruje ścieżkę względną `/crm/intake/legal` w `defineApiRoutes()`; pełne `/api` dodaje framework.
- [ ] Raw bytes HMAC są sprawdzane przed JSON parse; payload schema jest strict i walidowane dopiero po poprawnym podpisie.
- [ ] Wyjątek od sesji CRM obejmuje tylko endpoint intake i wymaga HMAC; zwykły anonimowy CRUD jest niemożliwy.
- [ ] Migracje dodają brakujące pola Lead wraz z uprawnieniami read/create/filter i testem na wspieranych dialektach DB.
- [ ] Deduplikacja kontaktu nie scala fuzzy ani wielu kandydatów; konflikty kierowane są do ręcznej obsługi.
- [ ] `business` nie tworzy automatycznie firmy; ownerId wynika z reguły serwera, nie SYSTEM_ACTOR.
- [ ] Idempotency receipt oraz wszystkie wpisy domenowe są spójne transakcyjnie; trwałe joby/outbox nie polegają wyłącznie na afterCommit.
- [ ] Testy obejmują podpis z niezmienionym raw body, zmienioną kolejność/format JSON, stale timestamp, replay, collision eventId, duplikat e-mail i równoległe submit.\n- [ ] Podpis HMAC, timestamp i eventId są weryfikowane przed rozpoczęciem transakcji.\n- [ ] Retry tego samego eventId nie duplikuje rekordów; eventId z innym payloadem jest odrzucany.\n- [ ] Opportunity powstaje przez `runtime.create()`, a nie przez bezpośredni zapis pola `stage`.
- [ ] E2E obejmuje publiczną stronę, submit, zapis CRM, widok pipeline i redirect (testy strony w repo strony; testy API/CRM w tym repo).
- [ ] TypeScript, lint, testy CRM i build przechodzą bez wyłączania ani osłabiania istniejących testów.

## Zależność i kolejność PR\n\nTen branch jest potomkiem `feat/crm-intake-lifecycle-bridge` (PR #61). Najpierw scala się wspólny serwis domenowy i wzorzec Lifecycle; następnie PR #59 implementuje publiczny endpoint intake. Kod frontendu publicznej strony pozostaje w repozytorium strony WWW i zostanie podłączony później.\n\n## Miejsca integracji w CRM do zweryfikowania

- `server/routes/index.ts` — rejestracja publicznej trasy.
- `server/routes/crm.ts` — obecne schematy Lead, Opportunity i źródłowa logika konwersji do refaktoryzacji w serwis domenowy.\n- `server/providers/crm.ts` i `server/lifecycles/opportunity.ts` — runtime i właściwe tworzenie Opportunity.
- `server/crm-resources.ts` — pola i uprawnienia CRM.
- migracje kolekcji `crmLeads` / `crmOpportunities`.
- `client/pages/crm` — widoczność kwalifikacji w istniejących widokach Leads/Opportunities.
- `tests/server`, `tests/database`, `tests/playwright` — testy backendu i CRM.

## Poza zakresem

Nowy CRM, drugi pipeline, automatyczne wysyłanie oferty, wycena usługi, automatyczne przypisywanie prawnika bez istniejących reguł, tworzenie Legal Matter po samym wysłaniu formularza, przenoszenie formularza do panelu CRM.

## Referencje implementacyjne NocoBase 3 — sprawdzone

- HTTP routes i API prefix: https://docs.nocobase.com/core/framework/http/routes/
- Workflow / Lifecycle identity, versions i create: https://docs.nocobase.com/core/developing-apps/business-workflows/
- Transactions, connection propagation i afterCommit: https://docs.nocobase.com/core/framework/database/transactions/

Publiczny frontend/formularz i strona podziękowania pozostają poza zakresem repo CRM. Ten PR dostarcza backend, model danych, kontrakt i testy CRM; integracja strony WWW jest osobnym zadaniem.