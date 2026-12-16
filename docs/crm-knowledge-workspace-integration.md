# CRM Knowledge tab update — workspace integration

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Przestrzeń robocza CRM

- Menu boczne prowadzi do modułów: Firmy, Kontakty, Szanse sprzedaży (lista, tablica kanban i skrzynka leadów), Zadania, Mail i Knowledge. Widok szans korzysta z pełnej szerokości okna, a wszystkie strony CRM używają tych samych komponentów shadcn/ui i motywu co reszta aplikacji.
- Szanse sprzedaży otwierają się domyślnie jako tablica kanban: kolumna na etap, liczba szans i suma wartości na etapie (każda waluta osobno), wyszukiwanie, filtr „Moje szanse” i planowana data zamknięcia (data przeterminowana jest wyróżniona). Można przełączyć na listę, przeciągać karty między etapami, zmienić etap z karty i otworzyć podgląd szansy.
- Skrzynka leadów: zsynchronizowane wiadomości z natywnego modułu Mail są widoczne w aplikacji, a lead powstaje dopiero po zatwierdzeniu przez człowieka. Lead przechowuje nadawcę i datę wiadomości oraz link do oryginalnego maila. Można dodać lub zmienić etykiety, utworzyć albo podlinkować zadanie, odrzucić leada i przekonwertować go do szansy sprzedaży (konwersja wymaga przypisanej firmy).
- Wspólny kontekst klienta: firma i kontakt są wybierane przy leadzie, szansie i zadaniu, a te same rekordy są widoczne w widokach firm, kontaktów, leadów, szans i zadań. Każdy odczyt i zapis sprawdza uprawnienia osoby, łącznie z scope uprawnień i dostępem do powiązanych obiektów.
- Weryfikacja VAT: firma może mieć NIP; przy tworzeniu lub edycji firmy dane z rejestru VAT są pobierane po NIP, a wynik, status i błąd są zapisywane bez nadpisywania potwierdzonych danych bez nowego żądania.
- AI Data Privacy Guard: dane CRM wysyłane do agentów AI przechodzą przez politykę ujawniania; poufne wartości są redagowane lub ukrywane zanim dotrą do modelu (szczegóły w osobnym wpisie AI Data Privacy Guard).
- Powiadomienia i workflow: skrzynka powiadomień w aplikacji oraz historia wykonań w Ustawieniach › Workflow management; ponowienia, deduplikacja i obsługa błędów należą do mechanizmów NocoBase.
- Jeszcze niedostępne: moduł spraw prawnych („Legal Matters”) i ujednolicona tożsamość klienta (osoba / firma) nie są wdrożone w tej aplikacji.

## PRD delta (append to the PRD file in the Knowledge tab)

- Przestrzeń robocza: jeden spójny interfejs CRM (menu boczne, wspólne komponenty) z modułami Firmy, Kontakty, Szanse sprzedaży z listą/kanbanem/skrzynką leadów i Zadania; widok szans zajmuje pełną szerokość.
- Pipeline: domyślny widok kanban, liczba i suma wartości na etapie osobno dla każdej waluty, wyszukiwanie, filtr moich szans, priorytet planowanej daty zamknięcia, przejścia etapów i podgląd szansy.
- Skrzynka: mail → lead po zatwierdzeniu przez człowieka → przegląd (nadawca, data, link do maila, etykiety) → zatwierdzenie (konwersja) albo odrzucenie → zadania powiązane z leadem.
- Kontekst klienta: firma i kontakt są wspólne dla leada, szansy i zadania; widoczność zależy od uprawnień.
- VAT: weryfikacja po NIP z zachowaniem dowodu i błędów; potwierdzone dane nie są nadpisywane po cichu.
- AI: odpowiedzi i odczyty agentów respektują polityki ujawniania; testy negatywne dowodzą, że pola chronione nie są ujawniane.
- Poza zakresem do czasu wdrożenia zależności: sprawy prawne (Legal Matters) i tożsamość klienta (Client Identity) — patrz sekcja braków w dokumencie wdrożenia.
