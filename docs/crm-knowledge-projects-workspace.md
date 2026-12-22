# CRM Knowledge tab update — delivery projects workspace (PM-37)

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (update the Projects section)

### Projekty realizacyjne (UI)

- `/crm/projects` to lista projektów realizacyjnych: wyszukiwanie po nazwie projektu, kliencie i szansie źródłowej, filtr statusu, licznik wyników oraz akcje wiersza **Zobacz** (drawer) i **Otwórz pełną stronę**. Klient wiersza to firma, a gdy projekt nie ma firmy — osoba kontaktowa (ten sam fallback co w podglądzie i na stronie projektu). Na telefonie wiersze zastępują karty z tytułem, statusem, klientem i szansą źródłową. Lista ma stany: wczytywanie, błąd z **Spróbuj ponownie** (401/403 bez ponawiania), pusty (**Brak projektów. Wygranie szansy otwiera projekt.**) i brak wyników filtrów.
- `/crm/projects/:id/drawer` to podgląd projektu: status (zmiana i zapis dla osób z prawem edycji), klient (firma albo osoba kontaktowa), szansa źródłowa, opiekun, data utworzenia, opis oraz zadania realizacyjne. Jedyną akcją formularzową jest **Nowe zadanie realizacyjne** (uprawnienie `crm.tasks` create); błąd zadania jest pokazany w formularzu.
- `/crm/projects/:projectId` to pełna strona projektu w warstwie nad listą, z breadcrumbem **Projekty › nazwa projektu**; pokazuje ten sam status i tego samego klienta co lista i podgląd. Powrót do listy zachowuje jej filtry.
- Statusy projektu: `planned`, `in_progress`, `on_hold`, `completed`, `cancelled`. Każdy jest zawsze zapisany słownie w badge obok koloru; nieznany status jest neutralny. Status zadania realizacyjnego ma osobne mapowanie kolorów i również jest zapisany słownie.
- Nie ma drugiej ścieżki tworzenia projektu: projekt nadal powstaje wyłącznie z wygranej szansy. Lista projektów nie ma akcji tworzenia.
- Uprawnienia: `crm.projects` view (lista, podgląd, strona), `crm.projects` edit (zmiana statusu), `crm.tasks` create (nowe zadanie). Lista czyta też firmy i osoby kontaktowe klienta, tak jak podgląd i strona projektu. Brak uprawnienia ukrywa akcję, a bezpośrednie wywołanie API jest odrzucane.

## PRD delta (append to the PRD file in the Knowledge tab)

- Workspace projektów realizacyjnych: spójna lista, podgląd i pełna strona jednego projektu; ten sam status i ten sam klient w każdym widoku.
- Statusy projektu czytelne bez polegania tylko na kolorze; kompletne teksty w en-US, zh-CN i pl-PL.
- Jedyna akcja formularzowa w workspace to utworzenie zadania realizacyjnego; tworzenie projektu z listy jest poza zakresem (projekt powstaje z wygranej szansy).
- Stany wczytywania, błędu i pustki pokryte na liście oraz w podglądzie i na stronie projektu.
- Lista projektów zwraca addytywnie firmy i osoby kontaktowe klienta, aby wiersz projektu powiązanego tylko z kontaktem pokazywał tę osobę; bez zmian modelu danych i pozostałych endpointów.
