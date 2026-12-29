# CRM Knowledge tab update — opportunity preview

The runner could not write to the deployed CRM Knowledge tab because it had no authorized CRM-app session or API key. Add the system entry below to the existing CRM system documentation and merge the PRD delta into the existing PRD entry.

## System documentation entry (add)

### Podgląd szansy

- Drawer `/crm/opportunities/:id/drawer` zachowuje w URL widok, wyszukiwanie i filtry listy. Po zamknięciu wraca do tego samego zawężonego widoku.
- Szczegóły, osoba, organizacja, aktywności, historia etapów i projekt mają własne stany wczytywania, odmowy, błędu i pustki; odmowa uprawnień nie jest prezentowana jako brak danych.
- Utworzenie aktywności korzysta z istniejącego `POST /crmOpportunities/:id/activities`. Zapis przenosi typ aktywności i używa klucza idempotencji; ponowienie z tym samym kluczem i tym samym wejściem zwraca ten sam rekord, a inne wejście pod tym kluczem jest odrzucane.
- Edycja aktywności pozostaje standardowym, chronionym idempotencją zapisem zadania. Historia etapów pozostaje oddzielona od aktywności.
- Escape zamyka drawer bez pytania, gdy formularz jest czysty. Przy niezapisanych danych pojawia się pytanie o ich odrzucenie.
- Widoczne teksty podglądu oraz kalendarz wyboru daty obsługują en-US, zh-CN i pl-PL.

## PRD delta

Drawer ma zachować stan listy w URL, prezentować niezależne stany sekcji, chronić niezapisane formularze przy Escape, a tworzenie aktywności musi być retry-safe. Wszystkie widoczne teksty podglądu i daty muszą być dostępne w en-US, zh-CN i pl-PL.
