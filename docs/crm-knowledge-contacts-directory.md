# CRM Knowledge tab update — contacts directory

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Katalog kontaktów (`/crm/contacts`)

- Lista pokazuje osobę (imię i nazwisko z odnośnikiem do profilu Customer 360), e-mail, telefon, stanowisko i firmę. Osoba bez firmy jest oznaczona jako **Klient indywidualny**, nigdy jako pusta firma.
- Wyszukiwanie obejmuje imię i nazwisko, firmę, e-mail i telefon. Filtr firmy oferuje wszystkie firmy, konkretną firmę oraz **Klient indywidualny**. Kolumny są sortowalne, a stronicowanie, rozmiar strony, wyszukiwanie i filtr są zapisane w adresie URL, więc odświeżenie i powrót z profilu zachowują widok listy.
- Na telefonie lista jest zestawem kart: każda karta pokazuje te same dane, a akcje wiersza (podgląd, profil, edycja) są dostępne przez menu dotykowe. Sortowanie i filtry otwierają się w arkuszach.
- **Nowy kontakt** i **Edytuj kontakt**: wymagane są imię i nazwisko; firma, e-mail, telefon i stanowisko są opcjonalne. Błąd pola (np. nieprawidłowy e-mail) jest pokazany przy polu, a błąd żądania (np. odmowa uprawnień lub błąd serwera) na górze formularza jako komunikat; formularz pozostaje otwarty, a przycisk wysyłki jest zablokowany podczas trwającego żądania.
- **Zmiana firmy osoby nigdy nie zmienia jej e-maila**: e-mail jest wysyłany wyłącznie z własnego pola. Wyczyszczenie firmy zapisuje `companyId = null`.
- Podgląd osoby pokazuje dane kontaktowe, firmę (albo **Klient indywidualny**), odnośnik do Customer 360 i akcję edycji.
- Teksty są kompletne w en-US, zh-CN i pl-PL.

## PRD delta (append to the PRD file in the Knowledge tab)

- Katalog osób ma wyszukiwanie, filtr firmy (z klientem indywidualnym), sortowanie i stronicowanie w URL; na telefonie karty z dotykowymi akcjami wiersza.
- Formularz tworzenia i edycji: wymagane imię i nazwisko, opcjonalna firma, e-mail, telefon i stanowisko; błędy pól oddzielone od błędów żądania; jedno wysłanie naraz.
- Zmiana firmy nie zmienia e-maila osoby; brak firmy to klient indywidualny, nie pusta firma.
- Poza zakresem: model `crmContacts`, migracje i endpointy.
