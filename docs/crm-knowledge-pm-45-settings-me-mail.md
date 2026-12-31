# CRM Knowledge tab update — app-owned settings, personal preferences and mail intake

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The run could not write to that tab (no authorized session or API key for the deployed CRM app was offered), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Ustawienia systemowe i osobiste (app-owned)

- `/settings` to jedna powłoka ustawień aplikacji: na komputerze jeden boczny panel nawigacji ustawień, na telefonie ten sam panel w wysuwanym oknie otwieranym przyciskiem nawigacji. Nie ma drugiego sidebara: strony modułów (np. Zarządzanie procesami) nie powtarzają menu ani nagłówka, a przełączanie widoków odbywa się zakładkami modułu.
- Strona główna `/settings` przekierowuje do pierwszej strony ustawień, do której osoba ma dostęp, w kolejności menu. Kategoria lub strona bez uprawnienia nie jest pokazywana, a osoba bez żadnego dostępu widzi pusty stan zamiast błędu.
- Zarządzanie procesami ma dwa widoki jako zakładki tego samego modułu: Definicje (`/settings/workflows/definitions`) i Wykonania (`/settings/workflows/executions`). Listy mają wyszukiwanie, sortowanie, paginację, odświeżanie i własne stany puste; brak definicji nie jest błędem.
- Przeglądarka bazy danych (`/settings/database-explorer`) pokazuje połączenia, tabele i pola. Na wąskim ekranie pokazuje jeden poziom naraz (najpierw tabele, potem pola wybranej tabeli), a wyszukiwanie zawęża listę tabel lub pól i wyraźnie mówi, gdy otwarta tabela wypadła z wyników.
- Obszar uprawnień (`client/pages/settings/permission-workspace.ts`) opisuje dla edytora ról obiekty biznesowe CRM, ich akcje z opisami, tytuły zakresów danych i powiązanie stron z obiektami. Własny slot rekordu, którego akcja dotyczy, jest ukrywany (np. tworzenie leada nie pokazuje ponownie zakresu Leadów), ale zakresy powiązanych kolekcji pozostają widoczne.
- `/me` to osobiste ustawienia: strona główna przekierowuje do pierwszej dostępnej strony, a Appearance (`/me/preferences`) ustawia język (gdy dostępnych jest wiele języków), tryb kolorów jasny, ciemny lub systemowy oraz preset motywu domyślny lub kompaktowy. Podgląd na stronie pokazuje gęstość i kolory wybranego presetu bez opuszczania ustawień.
- Zapisany motyw jest odtwarzany przed pierwszym malowaniem strony przez skrypt w `index.html`: strona nie mruga domyślnym motywem przy odświeżeniu ani przy otwarciu innej strony aplikacji. Skrypt i start klienta używają tego samego dokładnego `app.basePath`, zapisanych preferencji oraz skonfigurowanych `app.defaultColorScheme` i `app.defaultTheme`; nie dziedziczą wpisu z nadrzędnej aplikacji. Uruchomienie klienta ponownie stosuje zapis i normalizuje nieznane wartości. Przy niedostępnym magazynie przeglądarki zostaje wygląd domyślny.
- Mail: część app-owned to sekcja **Przychodząca poczta** na stronie Leadów, która listuje nieprzejęte wiadomości z zsynchronizowanej skrzynki, pozwala je przejąć jako lead i pokazuje stany ładowania, błędu i braku konta. Strona `/mail` należy do pluginu NocoBase Mail i nie jest zmieniana w tej aplikacji.
- Granica własności: powłoka ustawień, workflow, przeglądarka bazy danych, konfiguracja obszaru uprawnień, `/me` i sekcja mail-lead-intake są app-owned i rozwijane tutaj; strony użytkowników, ról, pluginów, powiadomień i bazy wiedzy NocoBase są plugin-owned i pozostają bez zmian.

## PRD delta (append to the PRD file in the Knowledge tab)

- Administracja i ustawienia osobiste są częścią produktu: jedna powłoka ustawień bez drugiego sidebara, pierwsza dostępna strona jako wejście, ukrywanie niedostępnych stron i kategorii.
- Appearance ma pełny podgląd i trzy kompletne języki interfejsu (en-US, zh-CN, pl-PL); zmiana trybu i presetu jest natychmiastowa i trwała, bez migotania po odświeżeniu.
- Preferencje wyglądu przed pierwszym renderem korzystają z dokładnej ścieżki bazowej aplikacji i jej wartości domyślnych z konfiguracji; nie przejmują ustawień zapisanych dla aplikacji nadrzędnej.
- Mail intake jest opisany jako app-owned część pracy na Leadach; strona `/mail` pozostaje własnością pluginu.
- Poza zakresem: przebudowa stron plugin-owned (użytkownicy, role, pluginy, powiadomienia, baza wiedzy) i jakakolwiek zmiana w upstream NocoBase.
