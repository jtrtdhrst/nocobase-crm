# CRM Knowledge tab update — workspace integration

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Przestrzeń robocza CRM

- Menu boczne prowadzi do modułów: Leady, Klienci (Firmy i Kontakty), Sprawy prawne, Szanse sprzedaży, Zadania, Mail i Knowledge. Widok szans korzysta z pełnej szerokości okna, a wszystkie strony CRM używają tych samych komponentów shadcn/ui i motywu co reszta aplikacji.
- Skróty klawiaturowe menu: cyfry `1–8` otwierają kolejno Home, Inbox (widok „Do obsłużenia” leadów; dawny adres `/crm/inbox`), Leady, Firmy, Kontakty, Sprawy prawne, Szanse i Zadania, a `9` otwiera i zamyka menu „More” z pozostałymi pozycjami (Terminy prawne, Mail, Wiedza). Menu „More” obsługuje się klawiaturą (strzałki, Tab, Enter/Space), a `Esc` zamyka je i wraca do przycisku. Cyfra działa tylko dla pozycji widocznej i dozwolonej; ukrycie jednej pozycji nie przesuwa numerów pozostałych. Numery widać przy etykietach (także w mobilnym panelu), a w zwiniętym menu w podpowiedzi; pozycje mają `aria-keyshortcuts`. Cyfry nie są przechwytywane podczas wpisywania w formularzach, filtrach, wyszukiwarce, edytorach ani dialogach, a skróty są nieaktywne w ustawieniach systemowych i osobistych.
- Leady to jedna przestrzeń robocza z dwiema zakładkami: „Wszystkie” (pełna lista, domyślna) i „Do obsłużenia” (tylko leady czekające na decyzję człowieka). Wybór zakładki jest w adresie (`/crm/leads?queue=inbox` dla widoku do obsłużenia), a stary adres `/crm/inbox` przekierowuje do tego widoku. Lead z maila przechowuje nadawcę, datę i link do oryginalnej wiadomości.
- Szanse sprzedaży otwierają się domyślnie jako tablica kanban: kolumna na etap, liczba szans i suma wartości na etapie (każda waluta osobno), wyszukiwanie, filtr „Moje szanse” i planowana data zamknięcia. Można przełączyć na listę, przeciągać karty między etapami i otworzyć podgląd szansy.
- Cykl leada: mail → lead po zatwierdzeniu przez człowieka → przegląd (nadawca, data, link do maila, etykiety, podsumowanie intake) → edycja, odrzucenie albo konwersja do szansy. Konwersja wymaga osoby kontaktowej albo firmy; obsługuje też klienta prywatnego (B2C) bez firmy.
- Wspólny kontekst klienta: klient to osoba, firma albo osoba powiązana z firmą. Firmy i kontakty współdzielą leady, szanse, zadania i sprawy prawne; każdy odczyt i zapis sprawdza uprawnienia osoby, łącznie ze scope uprawnień i dostępem do powiązanych obiektów.
- Sprawy prawne (Legal Matters): strona `/crm/matters` prowadzi rejestr spraw z numerem sprawy, statusem, klientem oraz powiązanym leadem i szansą. Z leada można utworzyć sprawę albo podlinkować istniejącą; jeden lead może mieć wiele spraw, a podlinkowana sprawa dziedziczy klienta leada, jeśli nie ma własnego.
- Weryfikacja VAT: firma może mieć NIP; przy tworzeniu lub edycji firmy dane z rejestru VAT są pobierane po NIP, a wynik, status i błąd są zapisywane bez nadpisywania potwierdzonych danych bez nowego żądania.
- AI Data Privacy Guard: dane CRM wysyłane do agentów AI przechodzą przez politykę ujawniania; poufne wartości są redagowane lub ukrywane zanim dotrą do modelu (szczegóły w osobnym wpisie AI Data Privacy Guard).
- Powiadomienia i workflow: skrzynka powiadomień w aplikacji oraz historia wykonań w Ustawieniach › Workflow management; ponowienia, deduplikacja i obsługa błędów należą do mechanizmów NocoBase.

## PRD delta (append to the PRD file in the Knowledge tab)

- Przestrzeń robocza: jeden spójny interfejs CRM z modułami Leady, Klienci, Sprawy prawne, Szanse sprzedaży i Zadania; widok szans zajmuje pełną szerokość.
- Pipeline: domyślny widok kanban, liczba i suma wartości na etapie osobno dla każdej waluty, wyszukiwanie, filtr moich szans, priorytet planowanej daty zamknięcia, przejścia etapów i podgląd szansy.
- Leady: dwie zakładki jednej przestrzeni („Wszystkie” domyślnie i „Do obsłużenia”), adres `/crm/inbox` przekierowuje do widoku do obsłużenia; mail → lead po zatwierdzeniu przez człowieka → przegląd (nadawca, data, link do maila, etykiety, intake) → edycja, odrzucenie albo konwersja → zadania powiązane z leadem.
- Nawigacja: skróty liczbowe w menu CRM w stylu Pipedrive (`1–8` sekcje, `9` More), widoczne numery przy etykietach i w podpowiedziach, obsługa klawiatury menu More; `2` otwiera widok „Do obsłużenia” leadów (dawny Inbox), a cyfry nie są przechwytywane podczas wpisywania.
- Klient: osoba, firma albo osoba powiązana z firmą; identyfikatory NIP/KRS są unikalne, a konwersja i sprawy zachowują tego samego klienta.
- Sprawy prawne: numer sprawy (unikalny), tytuł, opis, status, klient, lead i szansa; wiele spraw na jednego leada; tworzenie i podlinkowanie z leada; widoczność wg uprawnień.
- VAT: weryfikacja po NIP z zachowaniem dowodu i błędów; potwierdzone dane nie są nadpisywane po cichu.
- AI: odpowiedzi i odczyty agentów respektują polityki ujawniania; testy negatywne dowodzą, że pola chronione nie są ujawniane.
- Poza zakresem: surowe treści maili w CRM (przechowuje je Mail) i druga warstwa danych klienta.
