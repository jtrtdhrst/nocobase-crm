# CRM Knowledge tab update — Planner

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry; the PRD delta below is already merged into `docs/crm-prd.md`, and both need copying into the Knowledge tab. The Planner is enabled at `/planner`.

## System documentation entry (add)

### Planner (planowanie tygodnia)

- Planner to strona `/planner` w menu CRM: obok kalendarza tygodnia leży backlog zadań, których nie zaplanowano w widocznym zakresie planowania. Nie zastępuje listy zadań, kanbana ani wpisów czasu pracy.
- Backlog ma wyszukiwarkę i filtr priorytetu. Kliknięcie zadania otwiera podgląd; przycisk „Zaplanuj zadanie” otwiera formularz terminu (data, godzina, czas trwania), dostępny także z klawiatury, więc przeciąganie nie jest jedynym sposobem planowania.
- Widok tygodnia zaczyna się w poniedziałek i ma nagłówki dni, skalę godzin, linię bieżącej godziny, nawigację poprzedni/następny/Today oraz wskaźnik strefy czasowej. Na telefonie siatka zachowuje czytelną szerokość dnia i przewija się poziomo wewnątrz karty; strona nie przewija się poziomo.
- Przeciągnięcie zadania z backlogu na slot tworzy zapisany blok. Domyślny czas trwania to szacunek zadania (`timeEstimateMinutes`), a bez szacunku 60 minut. Blok można przeciągnąć na inny dzień i godzinę oraz zmienić jego początek lub koniec uchwytami: siatka 15 minut, minimum 15 minut, maksimum 24 godziny.
- Kliknięcie pustego slotu otwiera tworzenie zadania z wypełnionym początkiem i czasem trwania; przycisk plus tworzy zadanie bez bloku. Formularz zbiera temat, osobę przypisaną, priorytet, szacunek, opcjonalny termin i powiązania CRM (firma, szansa, kontakt).
- Jedno zadanie może mieć wiele niezależnych bloków, a edycja jednego nie nadpisuje drugiego. Usunięcie bloku usuwa tylko ten przedział: zadanie, jego termin, status, właściciel i zapisany czas pracy zostają.
- Bloki są prywatne dla osoby, która je zaplanowała. Inny użytkownik nie odczyta ich ani nie zmieni, nawet gdy ma szeroki scope uprawnień. Nakładające się bloki są dozwolone, ale aplikacja ostrzega o kolizji.
- Zapis jest optymistyczny: nieudany zapis albo konflikt wersji przywraca poprzedni układ i pokazuje komunikat. Wersja bloku rośnie przy każdej zmianie, więc dwie karty przeglądarki nie nadpiszą się nawzajem.
- Uprawnienia: akcja „Plan schedule” zasobu `crm.tasks` obejmuje zadania i bloki harmonogramu (oraz wybór firm, kontaktów i szans). Bez niej strona nie wczyta danych. Zakończone i anulowane zadania zachowują istniejące bloki jako historię, ale nie przyjmują nowych.
- Bez uprawnienia do planowania backlog pozostaje tylko do odczytu (nie da się go przeciągnąć), a bloków nie można przesuwać ani zmieniać ich rozmiaru; bez uprawnienia do tworzenia pusty slot nie otwiera formularza nowego zadania.

## PRD delta (append to the PRD file in the Knowledge tab)

- Planner: tygodniowy kalendarz z backlogiem; przeciąganie, przesuwanie i zmiana rozmiaru bloków, tworzenie zadania z blokiem i bez bloku, wiele bloków na zadanie, podgląd zadania i akcja „Zaplanuj” z klawiatury.
- Model: `crmTasks.priority`, `timeEstimateMinutes`, `assigneeId` (właściciel `ownerId` bez zmian); nowa kolekcja `crmTaskScheduleBlocks` (zadanie, użytkownik, początek/koniec w UTC, strefa IANA, wersja, znaczniki czasu).
- Uprawnienia: `crm.tasks` z akcją „Plan schedule”; bloki prywatne per użytkownik; tworzenie idempotentne, zmiana i usunięcie z kontrolą wersji i własności.
- Poza zakresem: widoki miesiąca/dnia/4 dni, dodatkowe sekcje i zaawansowane filtry sidebara, tworzenie wydarzeń w Google Calendar, wielu przypisanych, branding ClickUp.
