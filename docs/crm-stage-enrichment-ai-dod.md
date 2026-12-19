# DOD — Uzupełnianie danych po zmianie etapu + aktualizacja przez AI

**Branch:** `feature/crm-stage-enrichment-ai`  
**Baza:** `main` @ `868a00934990b892d27fa05c36d7431887cc0e8d`  
**Data weryfikacji dokumentacji:** 2026-12-19  
**Status:** specyfikacja wykonawcza — implementacja i testy pozostają do wykonania.

## Cel biznesowy

Użytkownik ma móc przesuwać karty Leadów, Szans sprzedaży i Projektów bez wypełniania dodatkowych formularzy. Po zapisanej zmianie etapu/statusu system proponuje uzupełnienie informacji istotnych na kolejnym etapie. Użytkownik może wpisać wartości ręcznie albo dodać swobodną adnotację dla AI. AI analizuje adnotację razem z dozwolonym kontekstem rekordu, przygotowuje zmiany konkretnych pól, a użytkownik przegląda je i zatwierdza zapis w odpowiednim rekordzie CRM.

**Najważniejsza reguła:** brak danych dodatkowych nigdy nie blokuje utworzenia rekordu, przesunięcia karty, konwersji Leada ani zmiany statusu Projektu.

Nie budujemy osobnego „czatu z AI” ani drugiego CRM. Rozszerzamy istniejące rekordy, lifecycle, notatki, uprawnienia i integrację NocoBase Agents.

---

## 1. Stan zastany — ustalenia z repozytorium

Przed implementacją należy zachować następujące rozróżnienia:

1. **Szanse sprzedaży:** `crmOpportunities` mają Kanban z drag & drop w `client/pages/crm/opportunities-kanban.tsx`. Zmiana etapu przechodzi przez `moveOpportunityToStage()` i endpoint `POST /crmOpportunities/:id/fire`; etapu nie wolno zapisywać zwykłym CRUD-em. Endpoint obsługuje już `input` i `expectVersion`, ale UI obecnie ich nie wykorzystuje do wzbogacania rekordu.
2. **Leady:** `crmLeads.prospectStatus` jest osobnym cyklem Leada, niezależnym od pipeline'u Szansy. Konwersja ustawia status `converted` i tworzy Szansę. Nie wolno zmieniać statusu Leada przez przesunięcie powiązanej Szansy.
3. **Projekty:** w sprawdzonym drzewie repozytorium nie ma kolekcji `crmProjects` ani modułu projektowego. `crmMatters` to sprawy prawne z własnymi statusami `open/pending/closed`, numerem sprawy i relacjami do Leada/Szansy. **Nie wolno utożsamiać sprawy prawnej z Projektem ani wykorzystywać `crmMatters` jako zastępczej tabeli projektów.** W zakresie tej funkcji trzeba dostarczyć odrębny, pierwszorzędny model Projektu `crmProjects`, chyba że podczas implementacji zostanie odnaleziony inny już istniejący, autorytatywny moduł projektowy poza aktualnym repozytorium.
4. **Notatki:** `crmNotes` już obsługuje powiązania z Leadami, Szansami i sprawami. Należy go rozszerzyć o powiązanie z Projektem, zamiast tworzyć drugą, konkurencyjną historię notatek.
5. **AI:** plugin `@nocobase/app-plugin-agents` jest zarejestrowany po stronie klienta i serwera, a `@nocobase/app-plugin-ai-data-privacy-guard` chroni odczyty agentowe. Istniejące `server/routes/crm-agent.ts` udostępnia tylko wybrane encje i nie jest gotowym mechanizmem aktualizacji Leadów/Projektów przez Chat Agenta. Konfiguracja `server/config/agents.ts` ustawia CLI; sama w sobie nie konfiguruje modelu ani nie rejestruje biznesowych narzędzi Online Agenta.

## 2. Oczekiwany przebieg użytkownika

1. Użytkownik przeciąga kartę na nowy etap albo zmienia status z istniejącego widoku/formularza.
2. Backend zapisuje zmianę przez istniejący lifecycle lub właściwą operację domenową.
3. **Dopiero po potwierdzonym zapisie** UI otwiera okno „Uzupełnij informacje” dla docelowego etapu/statusu.
4. Formularz pokazuje tylko pola przypisane do danego typu rekordu i docelowego etapu. Wszystkie pola dodatkowe są opcjonalne.
5. Użytkownik może:
   - uzupełnić pola i wybrać „Zapisz”;
   - wpisać adnotację i wybrać „Przygotuj aktualizację przez AI”;
   - uzupełnić pola i adnotację jednocześnie;
   - wybrać „Pomiń” i wrócić do pracy bez cofania etapu.
6. AI zwraca propozycję strukturalną, a nie dowolny tekst. UI prezentuje różnice: pole, dotychczasowa wartość, proponowana wartość i krótkie uzasadnienie.
7. Użytkownik może zaakceptować całość, odrzucić propozycję lub poprawić pojedyncze wartości. Dopiero „Zastosuj zmiany” wykonuje zapis przez CRM API.
8. Gdy AI nie jest dostępne, adnotacja jest pusta albo przetwarzanie się nie powiedzie, ręczne pola nadal można zapisać. Błąd AI nie może cofnąć zmiany etapu.
9. Pominięte uzupełnienie musi być dostępne później z poziomu szczegółów rekordu. Dodaj czytelny stan/przypomnienie „Informacje do uzupełnienia”; nie wymuszaj ponownego otwierania okna po każdym odświeżeniu.

Zmiana o kilka etapów na Kanbanie (np. `new → proposal`) kończy się **jednym** oknem dla rzeczywistego etapu docelowego. Nie otwieraj osobnego formularza dla każdego przejścia pośredniego. Jeśli przejście częściowo się powiedzie, odśwież rekord i pokaż okno wyłącznie dla faktycznie zapisanego etapu.

## 3. Zakres pól — wszystkie opcjonalne

Pola mają być rzeczywistymi, zapisywanymi polami modelu CRM, nie tylko lokalnymi wartościami formularza ani treścią jednej wielkiej notatki. Przygotuj migracje addytywne, typy w `client/pages/crm/model.ts`, walidację, dozwolone pola zapisu, uprawnienia, odczyt i lokalizacje.

### Lead — `crmLeads`

Pola startowe do dodania (po sprawdzeniu, czy nie istnieje już równoważne pole):

- `contactOutcome` — rezultat ostatniego kontaktu;
- `needSummary` — rozpoznana potrzeba/problem;
- `budgetRange` — orientacyjny budżet;
- `decisionProcess` — proces i kryteria decyzji;
- `nextAction` — uzgodniony kolejny krok;
- `nextActionAt` — data kolejnego kroku;
- `disqualificationReason` — powód odrzucenia.

Mapowanie pól do `prospectStatus`:
- `contacted`: rezultat kontaktu, kolejny krok i termin;
- `qualified`: potrzeba, budżet, proces decyzyjny;
- `disqualified`: powód odrzucenia;
- `new`: formularz może przyjąć adnotację i dostępne informacje, bez wymogu wypełniania pól;
- `converted`: konwersja pozostaje osobną operacją. Nie pokazuj formularza, który sugeruje możliwość cofnięcia lub ręcznego nadpisania konwersji.

Zachowaj istniejące `intakeSource`, `intakeSummary` i `requestedOutcome`; nie duplikuj ich pod nowymi nazwami.

### Szansa sprzedaży — `crmOpportunities`

Pola startowe do dodania (bez powielania istniejących `amountCents`, `expectedCloseDate`, `currency` i `title`):

- `needSummary` — potwierdzona potrzeba klienta;
- `budgetRange` — budżet/zakres budżetu;
- `decisionMakers` — osoby i role decyzyjne;
- `decisionCriteria` — kryteria wyboru;
- `scopeSummary` — zakres proponowanego rozwiązania;
- `proposalSentAt` — data wysłania oferty;
- `proposalValidUntil` — termin ważności oferty;
- `objections` — zastrzeżenia klienta;
- `competitor` — konkurencyjne rozwiązania, jeśli zostały rzeczywiście wskazane;
- `commercialConditions` — uzgodnione warunki handlowe;
- `nextAction` / `nextActionAt` — kolejny krok i termin;
- `handoffSummary` — podsumowanie uzgodnień do przekazania do realizacji;
- `lossReason` — powód przegrania.

Mapowanie:
- `qualified`: potrzeba, budżet, decydenci i kryteria;
- `proposal`: zakres, oferta, termin wysłania/ważności;
- `negotiation`: zastrzeżenia, warunki, konkurencja, kolejny krok;
- `won`: podsumowanie przekazania do realizacji i finalne uzgodnienia;
- `lost`: powód przegrania i konkurencja.

Nie zmieniaj semantyki obecnego pipeline'u `new → qualified → proposal → negotiation → won/lost`. Etap zmienia wyłącznie lifecycle; formularz uzupełnia dane biznesowe.

### Projekt — nowa encja `crmProjects`

Jeżeli w trakcie implementacji nie zostanie potwierdzona istniejąca encja Projektu poza repozytorium, dostarcz w tym zakresie osobny model `crmProjects`. Minimum:

- `id`, `title`, `description`, `status`, `ownerId`;
- `opportunityId` i opcjonalnie `leadId`;
- relacje do klienta: `companyId` i/lub `contactId`;
- `scopeSummary`, `deliverables`, `riskSummary`;
- `startDate`, `targetEndDate`;
- `nextMilestone`, `nextAction`, `nextActionAt`;
- pola lifecycle wymagane przez wybrany model statusów.

Przyjmij bazowy cykl Projektu: `planned → in_progress → on_hold → in_progress → completed`, z możliwością zakończenia jako `cancelled` zgodnie z walidowanymi przejściami. Przejścia zapisuj przez `@nocobase/lifecycle`, nie przez zwykły update `status`. Utworzenie Projektu z wygranej Szansy ma być jawną, idempotentną operacją „Utwórz projekt” i nie może tworzyć duplikatów. Projekt nie jest sprawą prawną; `crmMatters` zachowuje obecny model i zastosowanie.

W widoku Projektów musi istnieć możliwość przejścia karty/statusu i otwarcia tego samego mechanizmu uzupełniania. Projekt powinien być widoczny jako osobna sekcja CRM i mieć standardowe uprawnienia, listę/szczegóły oraz powiązanie ze źródłową Szansą.

---

## 4. Adnotacja dla AI i kontrakt AI

Adnotacja jest zwykłym polem tekstowym „Adnotacja dla AI”. Użytkownik może opisać językiem naturalnym przebieg rozmowy, nowe ustalenia, zmianę potrzeb, obiekcje, warunki lub prośbę o korektę konkretnych danych. Limit długości: maksymalnie 5 000 znaków. Pole jest opcjonalne.

AI otrzymuje:
- typ encji, ID i faktyczny etap/status docelowy;
- dozwolone pola bieżącego rekordu oraz niezbędny kontekst powiązań, tylko w granicach uprawnień użytkownika;
- ręcznie wpisane w bieżącym formularzu wartości;
- adnotację użytkownika;
- listę pól dozwolonych dla danego etapu.

AI zwraca wynik zgodny ze ścisłym schematem, np.:
- `changes`: lista `field`, `proposedValue`, `reason`;
- `questions`: brakujące informacje, których nie da się ustalić;
- `summary`: krótki opis zrozumienia adnotacji.

Zasady:
- Model nie może zwracać arbitralnego SQL, kodu, nazw kolekcji ani dowolnych ścieżek pól.
- Pola i typy są walidowane ponownie na serwerze przez allowlistę właściwą dla encji i etapu.
- AI nie może zmieniać `id`, `stage/status`, `lifecycleVersion`, `ownerId`, relacji do klienta, powiązań Lead/Szansa/Projekt ani pól systemowych.
- AI nie może wymyślać wartości. Gdy informacja nie wynika z kontekstu, zwraca brak propozycji i pytanie uzupełniające.
- Domyślnie propozycja AI nie nadpisuje niepustej wartości. Nadpisanie wymaga pokazania starej i nowej wartości oraz świadomej akceptacji użytkownika.
- Wykorzystaj NocoBase 3 Agents / Chat Agent i wspierany mechanizm ustrukturyzowanego wyniku JSON Schema. Sprawdź dokładne publiczne API z wersji zainstalowanej w `package.json`; nie przenoś przykładów z NocoBase 2 ani nie twórz własnego klienta LLM z kluczem API w kodzie.
- Jeżeli Model Service/Chat Agent nie jest skonfigurowany w środowisku, ręczna edycja pozostaje dostępna, a UI pokazuje wyjaśnienie. Nie udawaj, że AI działa.

**Zapis:** model przygotowuje propozycję; człowiek zatwierdza ją w CRM. Akcja „Zastosuj zmiany” zapisuje tylko zaakceptowany, zweryfikowany patch. AI nie wykonuje samodzielnych, ukrytych zapisów do rekordów.

## 5. Dane, notatki, historia i idempotencja

- Zapis adnotacji korzysta z istniejącego `crmNotes` (`kind: note` lub odpowiedni istniejący typ), z jednoznacznym tytułem i linkiem do właściwego Leada/Szansy/Projektu. Dodaj nullable `projectId` do `crmNotes` i odpowiednie ograniczenia/indeksy.
- Nie twórz drugiej tabeli notatek ani drugiego systemu historii CRM.
- Jeżeli stan przetwarzania AI i zaakceptowany patch wymagają odrębnego trwałego audytu, dodaj niewielką encję np. `crmStageEnrichmentRuns`: encja/rekord, przejście, autor, status (`proposed/applied/skipped/failed`), referencja do notatki, bez kopiowania całej zawartości rekordu. Wynik/propozycja może być przechowywana jako JSON; nie zapisuj sekretów ani pełnych promptów w logach.
- Zapis ręcznych pól, notatki i metadanych operacji musi być odporny na ponowienie żądania. Używaj obecnego `executeIdempotentMutation` i formatu klucza przy mutacjach, bez budowania nowego, równoległego mechanizmu idempotencji.
- Przed zastosowaniem propozycji serwer ponownie odczytuje rekord i weryfikuje uprawnienia oraz wersję/snapshot. Jeżeli rekord zmienił się od wygenerowania propozycji, odrzuć nieaktualny patch jako konflikt i poproś o ponowne wygenerowanie/porównanie.
- Nie nadpisuj zmian wykonanych ręcznie po wygenerowaniu propozycji. Aktualizacja ma charakter patch, a nie zastąpienia całego rekordu.
- Zapis notatki i ręcznych wartości nie może zależeć od dostępności modelu.

## 6. Uprawnienia i ochrona danych AI

- Każda operacja wymaga uwierzytelnionego użytkownika.
- Zmiana etapu wymaga aktualnego uprawnienia lifecycle/advance lub właściwej operacji statusowej.
- Ręczny zapis i zatwierdzenie AI wymagają prawa edycji konkretnego rekordu i pól. Serwer ponownie sprawdza widoczność rekordu i wszystkie powiązane rekordy; brak dostępu odpowiada jak brak rekordu.
- Dodaj akcje i granty do composite resources oraz edytora uprawnień CRM w `client/pages/settings/permission-workspace.ts` i jego katalogu. Ukrycie przycisku w UI nie jest zabezpieczeniem.
- Odczyt danych dla modelu musi przejść przez istniejące `aiDataPrivacyGuardServiceToken.sanitizeRecords` po autoryzacji CRM. Polityka domyślna jest deny; nowe kolekcje i pola nie mogą automatycznie stać się widoczne dla AI.
- Nie obchodź guard'a przez bezpośredni odczyt tabeli, surowe SQL, nową ścieżkę CRM CLI ani wysłanie niesanitizowanego rekordu w kontekście strony.
- Adnotacja może zawierać dane osobowe wpisane przez użytkownika. Przed wysłaniem do modelu zastosuj istniejące reguły sanitizacji tekstu; nie zapisuj danych osobowych, tokenów ani poufnych treści do logów i telemetrii.
- Rozszerz `docs/ai-data-privacy-guard.md` oraz odpowiednie testy polityk. Nie dodawaj szerokiego `ALLOW` dla całej kolekcji ani dla danych osobowych.
- Jeżeli guard, autoryzacja albo model service zawiedzie, AI kończy się bezpiecznym błędem; ręczne pola i zapis etapu pozostają nienaruszone.

## 7. UI i zachowanie formularza

- Użyj istniejącego systemu UI projektu: shadcn primitives, współdzielonych komponentów CRM i wzorców formularzy/dialogów. Nie buduj osobnego stylu ani nie importuj komponentów NocoBase 2.
- Formularz ma tytuł zawierający typ rekordu i etap docelowy, sekcję pól etapu, pole „Adnotacja dla AI” oraz akcje: „Zapisz”, „Przygotuj aktualizację przez AI”, „Pomiń”.
- Po wygenerowaniu propozycji pokaż czytelny diff z możliwością edycji wartości i odrzucenia poszczególnych zmian.
- Przycisk zastosowania ma jasny opis i potwierdza zapis do wskazanego rekordu.
- Formularz nie może być warunkiem zmiany etapu; zamknięcie, Esc, backdrop, nawigacja, błąd sieci i odświeżenie nie mogą przywracać starego etapu.
- Zabezpiecz przed podwójnym submit, utratą wpisanych danych po błędzie, wyścigiem requestów i otwieraniem kilku okien dla jednego przejścia.
- Po zapisie odśwież właściwy rekord/listę i ogłoś zmianę przez istniejący mechanizm data-changes.
- Wszystkie teksty, walidacje, stany ładowania, błędy i opisy muszą być w `client/locales/`; bez hardkodowanych napisów.
- Formularz musi działać na desktopie i mobile oraz być dostępny z klawiatury.

## 8. Zakres kodu do sprawdzenia / prawdopodobne punkty integracji

To nie jest zamknięta lista plików — implementujący ma przeszukać wszystkie ścieżki zapisu i aktualizacji tych encji.

- Kanban Szans: `client/pages/crm/opportunities-kanban.tsx`, `client/pages/crm/opportunities.tsx`, `client/pages/crm/model.ts`.
- Podgląd i szczegóły Szansy: `client/pages/crm/opportunity-preview.tsx`.
- Lead i konwersja: `client/pages/crm/lead-detail.tsx`, pozostałe widoki `client/pages/crm/leads*`, `server/routes/crm.ts`.
- Projekt: nowa strona/model/route dla `crmProjects`, chyba że zostanie potwierdzona istniejąca encja poza bieżącym repo.
- Uprawnienia: `server/crm-resources.ts`, `client/pages/settings/permission-workspace.ts`, `client/pages/settings/permission-catalog.ts` oraz testy uprawnień.
- Agent i prywatność: `server/routes/crm-agent.ts`, rejestracja narzędzi/adapterów Agents, `packages/app-plugin-ai-data-privacy-guard/` (tylko przez publiczne API pluginu), polityki i testy.
- Schema: nowe addytywne migracje w `database/main/migrations/`; wygenerowane artefakty kolekcji utrzymywać zgodnie z regułami repo.
- Dokumentacja: `docs/crm-prd.md`, `.agents/rules/crm.md`, `.agents/rules/ai-privacy-guard.md`, `docs/ai-data-privacy-guard.md` i wpis CRM Knowledge, jeżeli kanał wdrożeniowy będzie dostępny.

## 9. Testy akceptacyjne — wymagane przed zakończeniem

### UI / Kanban / formularze

- [ ] Przesunięcie Szansy do następnego etapu zapisuje etap i otwiera dokładnie jedno okno dla etapu docelowego.
- [ ] Przeskok o kilka etapów nie otwiera formularzy pośrednich.
- [ ] Przeciągnięcie do niedozwolonego etapu nadal jest blokowane przez istniejący lifecycle.
- [ ] Wybranie „Pomiń”, Esc lub zamknięcie okna nie cofa zapisanego etapu.
- [ ] Wszystkie dodatkowe pola mogą pozostać puste; brak wartości nie blokuje zapisu etapu, formularza ani konwersji.
- [ ] Błąd zapisu pola zachowuje wpisane dane i pozwala ponowić próbę.
- [ ] Po pominięciu uzupełnienie można otworzyć później z rekordu.
- [ ] Zmiana statusu Leada uruchamia ten sam wzorzec, ale konwersja i status `converted` pozostają chronione.
- [ ] Projekt ma oddzielny Kanban/status flow i używa tego samego mechanizmu formularza.

### AI / poprawność danych

- [ ] Adnotacja wraz z aktualnym kontekstem tworzy propozycję JSON zgodną z allowlistą pól i etapów.
- [ ] AI nie aktualizuje bazy przed kliknięciem „Zastosuj zmiany”.
- [ ] Użytkownik może odrzucić całość lub wybrane pola i poprawić wartości przed zapisem.
- [ ] Nieprawidłowe pole, typ, zbyt długi tekst i próba zmiany pola systemowego są odrzucane na serwerze.
- [ ] Puste lub niejednoznaczne źródło nie powoduje halucynacji wartości; AI zwraca pytanie/brak propozycji.
- [ ] AI domyślnie nie nadpisuje istniejących wartości bez jawnej akceptacji.
- [ ] Zmiana rekordu po wygenerowaniu propozycji powoduje konflikt i wymusza ponowne odczytanie danych.
- [ ] Idempotentne ponowienie nie tworzy duplikatów notatek, projektów ani zmian.
- [ ] Awaria modelu lub brak jego konfiguracji nie blokuje ręcznego zapisu.

### Uprawnienia / prywatność

- [ ] Użytkownik bez prawa edycji rekordu nie może zastosować patcha przez API, nawet znając URL.
- [ ] Użytkownik z ograniczonym zakresem widzi i aktualizuje tylko dozwolone rekordy.
- [ ] Agent nie otrzymuje pól bez jawnej polityki AI; pola poufne i dane osobowe są maskowane/omijane zgodnie z guardem.
- [ ] Adnotacja zawierająca NIP, PESEL, telefon, e-mail, token lub dane bankowe jest sanitizowana przed modelem.
- [ ] Brak guard'a, błąd sanitizacji lub brak autoryzacji działa fail-closed.
- [ ] Agent nie może wywołać operacji oznaczonych jako human-only ani zmienić lifecycle/statusu przez zwykły patch.

### Projekt / dane / regresja

- [ ] `crmProjects` jest odrębną encją; `crmMatters` nadal reprezentuje sprawy prawne i wszystkie dotychczasowe testy spraw przechodzą.
- [ ] Utworzenie Projektu z wygranej Szansy zachowuje relacje do Szansy i klienta, jest idempotentne i nie tworzy duplikatu.
- [ ] Migracje działają na świeżej bazie i istniejącej bazie; są addytywne i nie niszczą istniejących rekordów.
- [ ] Uprawnienia Projektów i uzupełnień są widoczne w edytorze ról i działają po stronie serwera.
- [ ] PRD, model danych, dokumentacja prywatności i lokalizacje odpowiadają rzeczywistemu kodowi.

### Kontrola jakości

- [ ] Testy jednostkowe logiki formularza/pól etapów i Kanbanu.
- [ ] Testy serwerowe migracji, lifecycle, endpointów, autoryzacji, idempotencji, konfliktów i prywatności.
- [ ] Playwright E2E dla scenariusza Lead → Szansa → Projekt oraz pominięcia i ponownego uzupełnienia.
- [ ] Uruchomione właściwe testy przed push.
- [ ] `pnpm check` / CI: testy, typecheck, lint, format i build — wszystkie wymagane checki zielone.
- [ ] PR opisuje zmienione encje, migracje, polityki AI, scenariusze testowe i ewentualne wymagania konfiguracji Model Service.

## 10. Warunek zakończenia

Nie uznajemy zadania za wykonane, jeżeli jest tylko modal, makieta UI, pole tekstowe bez zapisu, prompt bez wywołania agenta, agent bez sanitizacji, zmiana etapu zapisana przez CRUD, patch bez ponownej autoryzacji albo testy ograniczone do snapshotu.

**Gotowe oznacza działający przepływ end-to-end:** karta zmienia etap bez wymuszania danych → użytkownik może uzupełnić opcjonalne pola → może dopisać adnotację → AI przygotowuje zweryfikowaną propozycję → użytkownik ją zatwierdza → właściwy Lead/Szansa/Projekt zostaje zaktualizowany → historia i uprawnienia pozostają spójne.

---

## Weryfikacja dokumentacji NocoBase 3

Dokumentację sprawdzono w trzech przebiegach tematycznych (stan na 2026-12-19):

### 1. Lifecycle i procesy

- [Workflow — NocoBase 3](https://docs.nocobase.com/core/developing-apps/business-workflows/) — `defineLifecycle`, transition history, pola `status/lifecycleVersion/lifecycleDefinition`, `runtime.fire()`, `input`, `expectVersion`, transakcyjność i deduplikacja `requestId`.
- Wniosek dla CRM: etapy Szans i Projektów zmieniać przez lifecycle; formularz uzupełniania jest działaniem następującym po utrwalonym przejściu, a nie walidatorem blokującym przejście.

### 2. API, walidacja, autoryzacja i zapisy

- [HTTP routes and APIs](https://docs.nocobase.com/core/developing-apps/apis-and-services/) — custom business endpoints, `apiValidator`, auth middleware, database policies, standardowe błędy oraz `Idempotency-Key`.
- [Repository data APIs](https://docs.nocobase.com/core/framework/http/repository-routes/) — standardowe operacje Repository kontra custom route dla operacji z kontrolą stanu, wieloma zakresami uprawnień lub efektami ubocznymi.
- [Permission management](https://docs.nocobase.com/core/using-plugins/authorization/permissions/) — composite resources i polityki rekordów/pól; sama obecność kolekcji nie rejestruje uprawnień.
- Wniosek dla CRM: endpoint „prepare/apply” musi walidować wejście, ponownie sprawdzać uprawnienia, używać polityk rekord/pole, obsługiwać konflikty i idempotencję.

### 3. UI i AI w NocoBase 3

- [UI components and interactions](https://docs.nocobase.com/core/developing-apps/pages-and-interactions/) — shadcn conventions, ponowne używanie komponentów aplikacji, obsługa dialogów, stanów błędu i asynchronicznych akcji.
- [Agents](https://docs.nocobase.com/core/using-plugins/agents-and-knowledge/agents/) oraz [Online Agents](https://docs.nocobase.com/manual/agent/online-agent/) — Chat Agent vs Coding Agent, narzędzia biznesowe z autoryzacją, strukturalne propozycje formularzy, JSON Schema i granica człowiek/AI.
- Wniosek dla CRM: użyć zainstalowanego pluginu Agents i jego publicznego API zgodnego z wersją projektu; propozycję pokazać użytkownikowi i wymagać jawnego zastosowania. Nie używać dokumentacji NocoBase 2.

