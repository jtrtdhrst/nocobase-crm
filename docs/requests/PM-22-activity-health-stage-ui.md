# PM-22 — Wskaźnik następnej aktywności i porządek etapu Opportunity

> **Status (2026-12-20): wdrożone na `main`.** Ten plik zachowuje pierwotne kryteria akceptacji i nie jest otwartym zadaniem. Aktualna logika jest w [wspólnym helperze](../../client/pages/crm/opportunity-board-utils.ts) i [widoku Opportunities](../../client/pages/crm/opportunities.tsx); scenariusz sprawdza [test E2E](../../tests/playwright/crm-opportunity-activity-indicator.test.ts), uruchamiany przez wymagany [workflow PR](../../.github/workflows/nb-studio-crm-test.yml).

**Typ:** feature / UX + logika prezentacji + E2E  
**Priorytet:** P0  
**Zależności:** PR #38 (Pipedrive pipeline) oraz PR #39 (typy aktywności Tasks). Najpierw scalić lub zintegrować oba zestawy zmian; nie tworzyć alternatywnego modelu aktywności.

## Cel

Na liście i kartach Opportunities użytkownik ma natychmiast widzieć, czy szansa ma zaplanowany następny krok. Nie może też oglądać trzykrotnie tego samego etapu w jednym widoku.

## 1. Kropka stanu aktywności

Dodać jeden, wyraźny wskaźnik obok tytułu / w stałym miejscu karty Opportunity, zgodnie z konwencją Pipedrive.

| Stan | Kolor | Reguła |
|---|---|---|
| Jest zaplanowana przyszła aktywność | zielony | Najbliższa otwarta aktywność ma poprawne dueAt późniejsze niż teraz |
| Brak zaplanowanej aktywności | żółty | Brak otwartej aktywności albo otwarta aktywność nie ma poprawnego terminu |
| Aktywność jest przedawniona | czerwony | Najbliższa otwarta aktywność ma dueAt wcześniejsze niż teraz |

- Do wyliczeń brać tylko aktywności otwarte / w toku. Statusy **done, completed, cancelled** nie są następną aktywnością.
- Jeżeli istnieje kilka aktywnych aktywności, wybrać najbliższą chronologicznie. Gdy najbliższa jest zaległa, kropka jest czerwona.
- Nie używać **expectedCloseDate** do udawania aktywności. Termin zamknięcia szansy i termin zadania to dwie różne rzeczy.
- Gdy użytkownik nie ma **crm.tasks/view**, nie pobierać szczegółów aktywności i nie pokazywać żółtej kropki sugerującej brak zadania. Wskaźnik ma być ukryty albo wyświetlić neutralny stan „brak dostępu”; nigdy nie maskować błędu API jako braku aktywności.
- Typ aktywności korzysta z **crmTasks.activityType** z PR #39: **call, meeting, email, follow_up, task**. Status zadania pozostaje oddzielnym polem.

## 2. Interakcja po kliknięciu

Kropka jest przyciskiem, nie dekoracją. Kliknięcie otwiera mały popover / tooltip z dostępnymi danymi:

- typ aktywności (Call / Meeting / Email / Follow-up / Task),
- tytuł / temat,
- termin w lokalnej strefie użytkownika, jeśli został ustawiony,
- status aktywności.

Przykład: **Call — Oddzwonić do klienta — 22 grudnia 2026, 13:00**.

Dla żółtego stanu bez aktywności: **Brak zaplanowanej aktywności** i krótka akcja **Dodaj aktywność**, jeżeli użytkownik ma uprawnienie create. Dla aktywności bez terminu pokazać typ i temat oraz jawne **Brak terminu**; nie wymyślać daty.

Wymagania dostępności:
- przycisk ma aria-label opisujący stan oraz tytuł/termin, gdy dostępne;
- popover obsługuje klawiaturę i zamknięcie Escape;
- kolor nie jest jedynym nośnikiem informacji — tekst w popoverze wyjaśnia stan;
- testy nie mogą polegać wyłącznie na kolorze CSS; dodać stabilne **data-activity-health="scheduled|missing|overdue"**.

## 3. Etap Opportunity — jeden raz na widok

Etap już jest widoczny jako kolumna Kanban / status w nagłówku podglądu. Usunąć powtórzenia, a nie zmieniać logiki lifecycle.

- **Kanban:** nazwę etapu pokazuje nagłówek kolumny. Na karcie nie wyświetlać dodatkowej pastylki etapu ani dropdownu z aktualnym etapem. Nie powielać ich w stopce karty.
- **Podgląd Opportunity:** etap jest pokazany raz w nagłówku drawer, obok tytułu. Usunąć etap z sekcji Details i każdy drugi status badge / selector wyświetlający ten sam aktualny etap.
- **Lista:** jeżeli kolumna Stage jest widoczna, nie dokładać drugiej etykiety etapu w tytule lub akcjach wiersza.
- Pozostawić akcję przejścia do następnego etapu (**Advance to ...**) i drag-and-drop, jeśli uprawnienia pozwalają. Tekst akcji ma opisywać następny krok, a nie powtarzać aktualny etap.
- **Won** i **Lost** pozostają wynikami końcowymi, nie kolumnami aktywnego Kanban (PR #38).
- Nie usuwaj historii zmian etapu — to audyt, a nie powtórzony status bieżący.

## 4. Reguły techniczne

- Wspólną logikę obliczenia stanu aktywności trzymaj w jednym helperze, używanym przez Kanban i List. Bez rozjeżdżających się implementacji.
- Używać dueAt w ISO i porównywać jako instants; renderować w locale i lokalnej strefie użytkownika. Nie porównywać surowych stringów dat.
- Uwzględnić granicę dueAt === now, niepoprawne daty, zmianę dnia, DST oraz ponowne pobranie danych po dodaniu/zamknięciu aktywności.
- Stosować tokeny semantyczne / istniejący system motywu; nie wpisywać losowych kolorów i nie restylować całego CRM.
- Aktualizacja aktywności musi aktualizować wskaźnik bez pełnego reloadu.
- Nie dodawać time trackingu ani sum czasu. Aktywność nie oznacza mierzenia czasu pracy.

## Testy wymagane w pierwotnym briefie

### Unit

- Brak aktywności → missing.
- Tylko done/completed/cancelled → missing.
- Otwarta aktywność bez terminu / z niepoprawnym terminem → missing.
- Jedna przyszła → scheduled.
- Jedna zaległa → overdue.
- Kilka aktywności: zaległa najbliższa wygrywa; zakończone są ignorowane.
- Granica czasu, różne strefy, zmiana dnia i DST.
- Zmiana typu z Call na Meeting aktualizuje label, nie zmienia statusu zadania.

### Client component

- Każdy stan ma tekstową etykietę i właściwe data-activity-health.
- Kliknięcie pokazuje typ, temat i termin; Escape zamyka popover.
- Brak uprawnień nie jest prezentowany jako brak aktywności.
- Stan i popover działają w List oraz Kanban.
- Karta nie renderuje powtórzonej pastylki etapu i dropdownu etapu.
- Drawer pokazuje bieżący etap tylko w nagłówku; Details go nie duplikuje.

### Playwright E2E

Dodać **tests/playwright/crm-opportunity-activity-indicator.test.ts**:

1. Utworzyć trzy Opportunities z aktywnościami: przyszła Call, zaległa Meeting, aktywność bez terminu / brak aktywności.
2. Potwierdzić na kartach odpowiednio scheduled (zielony), overdue (czerwony), missing (żółty).
3. Kliknąć każdą kropkę i potwierdzić typ, temat, termin lub Brak terminu.
4. Zamknąć zaległą aktywność i sprawdzić, że wskaźnik przechodzi do następnej otwartej aktywności albo missing.
5. Otworzyć drawer jednej Opportunity: status pojawia się raz w nagłówku, nie ma drugiego pola Stage w Details.
6. W Kanban potwierdzić, że bieżący etap wynika wyłącznie z kolumny, karta nie ma badge/dropdownu etapu.
7. Przejść do List i potwierdzić jedną kolumnę Stage oraz ten sam wskaźnik aktywności.
8. Użyć widoku użytkownika bez crm.tasks/view: nie ujawnia się temat, typ ani termin aktywności i nie ma fałszywego „brak aktywności”.
9. Sprawdzić mobile viewport, focus, Escape i brak poziomego overflow.

## Definition of Done z pierwotnego briefu

- [ ] Jeden wspólny helper oblicza stan kolejnej aktywności.
- [ ] Zielony / żółty / czerwony stan odpowiada regułom powyżej.
- [ ] Kliknięcie wyświetla typ, temat i termin.
- [ ] Uprawnienia Tasks są respektowane bez fałszywych stanów.
- [ ] Etap nie jest powielany: Kanban = kolumna, drawer = nagłówek, List = jedna kolumna.
- [ ] Testy unit/client/server i Playwright przechodzą.
- [ ] Wskazany Playwright E2E jest uruchamiany jako wymagany krok PR CI na świeżej, izolowanej bazie; sama instrukcja lokalnego uruchomienia nie wystarcza.
- [ ] pnpm typecheck, pnpm lint, pnpm test, pnpm build i E2E są zielone.

## Uruchomienie testów

    pnpm test:e2e:app tests/playwright/crm-opportunity-activity-indicator.test.ts
    pnpm test
    pnpm typecheck
    pnpm lint
    pnpm build
