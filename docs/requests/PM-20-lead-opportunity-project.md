# PM-20 — Jeden lejek: Lead → Opportunity → Project

> **Status (2026-12-20): wdrożone na `main`.** Ten plik zachowuje pierwotne kryteria akceptacji i nie jest otwartym zadaniem. Aktualny kod znajduje się w [widoku Projects](../../client/pages/crm/projects.tsx) i [migracji](../../database/main/migrations/202612190001_create_crm_projects.ts); ścieżkę przeglądarkową sprawdza [test E2E](../../tests/playwright/crm-lead-opportunity-project.test.ts), dodany do wymaganego [workflow PR](../../.github/workflows/nb-studio-crm-test.yml).

**Typ:** feature / model domenowy + API + UI + E2E  
**Priorytet:** P0  
**Cel produktu:** uporządkować obsługę handlową i realizację jako jeden proces biznesowy, a nie trzy niezależne moduły CRM.

## Problem i oczekiwany rezultat

System ma prowadzić rekord przez kolejne, jednoznaczne etapy:

1. **Lead** — potencjalny temat / zapytanie przed kwalifikacją.
2. **Opportunity (szansa sprzedaży)** — zakwalifikowana możliwość handlowa z wartością, właścicielem i etapem sprzedaży.
3. **Project** — realizacja uruchamiana po wygraniu szansy.

Lead nie jest projektem, Opportunity nie jest projektem, a Project nie jest kolejnym etapem pipeline sprzedaży. Każdy obiekt ma osobny cel, status i historię, ale rekordy muszą zachować powiązania między sobą.

## Stan w chwili przygotowania briefu

- Obecny endpoint **POST /crmLeads/:id/convert** tworzy Opportunity i zachowuje transakcyjną ochronę przed podwójną konwersją.
- PR #38 (**feat/opportunities-pipedrive-ux**) wprowadza aktywne etapy **New → Qualified → Proposal → Negotiation**; **Won** i **Lost** są wynikami końcowymi, a nie kolumnami pipeline.
- Repo nie ma jeszcze encji **crmProjects** ani kompletnego przepływu Opportunity → Project.
- Istnieją **crmMatters** dla spraw prawnych. **Nie wolno używać crmMatters jako zamiennika Project.**
- Implementację rozpoczynać na aktualnym **main po scaleniu #38**. Nie kopiować na nowo logiki pipeline ani nie tworzyć drugiego mechanizmu lifecycle.

## Reguły domenowe — bez wyjątków w UI/API

### Lead → Opportunity

- Konwersja jest dostępna po zakwalifikowaniu Leada (**prospectStatus = qualified**).
- Jedna konwersja tworzy jedną szansę i zachowuje **convertedOpportunityId** na Leadzie.
- Zachować firmę, osobę kontaktową, właściciela, relację **client**, notatki oraz historię. Istniejące taski Lead nie mogą zniknąć ani zostać skopiowane bez kontroli duplikatów.
- Konwersja jest transakcyjna i idempotentna. Równoległe żądania nie mogą utworzyć dwóch Opportunities.
- Zmiana etapu Opportunity nie zmienia prospectStatus skonwertowanego Leada.

### Opportunity → Project

- **Tylko Opportunity z wynikiem Won może utworzyć Project.** Lost i aktywna szansa nie mogą.
- MVP: jedna Opportunity może utworzyć maksymalnie jeden Project. Wymusić to unikalnym **sourceOpportunityId** w bazie, nie tylko blokadą przycisku.
- Project zachowuje **sourceOpportunityId**, **companyId**, **contactId** i **ownerId** z Opportunity. Pola firmy/kontaktu mogą być puste tylko wtedy, gdy pozwala na to istniejący model klienta; nie tworzyć fikcyjnej firmy.
- Akcja jest dostępna w podglądzie Opportunity oraz w profilu firmy, ale z profilu firmy użytkownik najpierw wybiera jedną z wygranych Opportunities tej firmy.
- Jeżeli firma nie ma wygranej szansy, nie pokazuj działającego skrótu omijającego lejek. Pokaż wyjaśnienie: najpierw utwórz Leada, przekonwertuj go na Opportunity i wygraj szansę.
- Powtórzenie żądania zwraca istniejący Project dla tej Opportunity; nie tworzy duplikatu.
- Project nie zamyka, nie usuwa i nie przepisuje Opportunity. Historia handlowa pozostaje historią handlową.

### Project — oddzielna domena realizacji

- Dodać kolekcję **crmProjects** oraz osobny moduł **/crm/projects**.
- Minimalne pola: **id, title, description, sourceOpportunityId, companyId, contactId, ownerId, status, createdAt, updatedAt**.
- Statusy MVP: **planned, in_progress, on_hold, completed, cancelled**. Nie używać new, qualified, proposal, negotiation, won ani lost jako statusów projektu.
- Dodać **projectId** do **crmTasks**. Zadania realizacyjne są powiązane z Project; zadania handlowe pozostają przy Opportunity. Nie mieszać ich w jednym pipeline statusów.
- Project ma osobny widok szczegółów i listę z klientem, źródłową szansą, właścicielem i statusem.
- **crmMatters** nadal oznacza sprawę prawną. Project może być powiązany z klientem i Opportunity, ale nie może automatycznie tworzyć Matter.

## API, transakcje i bezpieczeństwo

- Dodać serwerowe akcje domenowe dla konwersji; nie realizować konwersji przez serię niezależnych zapisów z przeglądarki.
- Wszystkie zapisy używają **executeIdempotentMutation** / istniejącego mechanizmu idempotencji i mutation receipts.
- Weryfikować polityki **crm.leads, crm.opportunities, crm.projects, crm.tasks** oraz widoczność każdego rekordu źródłowego. Rekord niewidoczny ma być traktowany jak nieistniejący.
- Dodać jawny zasób i akcje uprawnień **crm.projects** w **client/pages/settings/permission-workspace.ts**.
- Błędy: niewłaściwy stan Opportunity → 400; brak uprawnień → 403/404 zgodnie z obecnym wzorcem ukrywania obcych rekordów; konflikt idempotencji / unikalności → bez duplikatu, z jednoznaczną odpowiedzią.
- Migracja ma być samodzielna, z pełnym down, bez edycji już scalonych migracji. Zachować istniejące rekordy Leads, Opportunities, Tasks i Matters.

## UI i nawigacja

- Nawigacja ma pokazywać osobne moduły **Leads**, **Opportunities** i **Projects** w kolejności odpowiadającej procesowi.
- W Leadzie: status kwalifikacji i akcja **Convert to opportunity** dopiero w stanie qualified.
- W Opportunity: status pipeline zgodny z PR #38; po Won dostępna akcja **Create project**.
- W Project: link do źródłowej Opportunity oraz klienta; z Opportunity można otworzyć utworzony Project.
- W profilu firmy: **Create lead**; **Create project** prowadzi przez wybór wygranej Opportunity tej firmy. Nie dodawać formularza tworzącego Project bez źródłowej wygranej szansy.
- Po wykonaniu akcji aktualizować UI i listy bez ręcznego odświeżania strony. Pokaż loading, błąd i potwierdzenie istniejącego Project.

## Zakres poza tym zadaniem

- Nie dodawać konfigurowalnych wielu pipeline'ów — obecny PRD pipeline opisuje je jako osobny, niewdrożony temat.
- Nie budować pełnego narzędzia do zarządzania projektami, Gantta ani śledzenia czasu.
- Nie dodawać konwersji Opportunity → Lead ani cyklicznego cofania etapów.
- Nie usuwać ani nie reinterpretować crmMatters.
- Nie implementować nowych integracji zewnętrznych.

## Testy wymagane w pierwotnym briefie

### Unit / model
- Dozwolona i niedozwolona macierz konwersji (Lead qualified/unqualified; Opportunity Won/Lost/active).
- Statusy Project nie są statusami Opportunity.
- Powtórne wywołanie konwersji nie tworzy drugiego rekordu.
- Jedna Opportunity nie może mieć dwóch Projects.

### Server integration
- Lead qualified tworzy Opportunity, zapisuje źródłowe powiązanie i relację klienta.
- Lead niezakwalifikowany nie może zostać przekonwertowany także bezpośrednim API.
- Dwie równoległe próby konwersji Leada tworzą najwyżej jedną Opportunity.
- Won tworzy Project i dziedziczy klienta oraz właściciela.
- Active i Lost odrzucają tworzenie Project.
- Dwie równoległe próby tworzenia Project zwracają ten sam Project / konflikt bez duplikatu.
- Użytkownik bez praw do Project, Opportunity lub rekordu klienta nie może ominąć zakresów przez konwersję.
- Task realizacyjny zapisuje się z projectId; task handlowy nadal jest przypięty do Opportunity.
- Migracja up/down zachowuje dane testowe i poprawnie usuwa nowe elementy schematu.

### Playwright E2E — pełna ścieżka biznesowa

Dodać **tests/playwright/crm-lead-opportunity-project.test.ts** i przejść rzeczywisty UI:

1. Utworzyć firmę, osobę kontaktową i Lead z tymi powiązaniami.
2. Spróbować konwersji przed kwalifikacją — UI i API blokują.
3. Ustawić Lead jako qualified i przekonwertować.
4. Sprawdzić Opportunity, źródłowy Lead, klienta, kontakt i historię.
5. Przejść Opportunity przez etapy do Negotiation, następnie oznaczyć jako Won.
6. Z podglądu Opportunity utworzyć Project; potwierdzić linki w obie strony.
7. Dodać task realizacyjny do Project i sprawdzić, że nie zmienił statusu Opportunity.
8. Otworzyć profil firmy, wybrać jej wygraną Opportunity i wejść do tego samego Project.
9. Ponowić akcję i potwierdzić brak duplikatu.
10. Sprawdzić, że Matter nie został utworzony automatycznie.

Dodać też wariant bez uprawnień i wariant próby Project dla Opportunity active/Lost.

## Definition of Done z pierwotnego briefu

- [ ] Migracja up/down i testy danych istniejących.
- [ ] Serwerowe akcje konwersji są autoryzowane, transakcyjne i idempotentne.
- [ ] Moduł Projects, nawigacja, uprawnienia i szczegóły są kompletne.
- [ ] Lead → Opportunity → Project działa od początku do końca w UI.
- [ ] Linki i historia źródłowa są zachowane.
- [ ] Testy jednostkowe, serwerowe i Playwright przechodzą.
- [ ] Wskazany Playwright E2E jest uruchamiany jako wymagany krok PR CI na świeżej, izolowanej bazie; sama instrukcja lokalnego uruchomienia nie wystarcza.
- [ ] pnpm typecheck, pnpm lint, pnpm test, pnpm build oraz właściwy E2E są zielone.
- [ ] PR zawiera opis migracji, uprawnień, scenariuszy E2E i dowód z uruchomienia preview.

## Uruchomienie testów

    pnpm test:e2e:app tests/playwright/crm-lead-opportunity-project.test.ts
    pnpm test
    pnpm typecheck
    pnpm lint
    pnpm build

Nie oznaczać E2E jako zaliczonego na podstawie samego testu API lub screenshotu. Playwright ma przejść prawdziwy przepływ w odizolowanej aplikacji.
