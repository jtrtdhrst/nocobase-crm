# CRM Knowledge tab update — company and contact persons

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Firma i osoby kontaktowe

- Firma (`crmCompanies`) jest wyłącznie organizacją: nie ma pola e-mail. Adres e-mail należy do konkretnej osoby (`crmContacts.email`) i jest edytowany na jej profilu. Zmiana danych firmy nigdy nie zmienia e-maila żadnej osoby.
- Jedna firma może mieć wiele osób kontaktowych. `crmContacts.companyId` pozostaje opcjonalne: kontakt bez firmy to klient prywatny (osoba fizyczna), kontakt z firmą to jej osoba.
- Lista firm nie ma kolumny Email, a formularz tworzenia i edycji firmy nie ma pola Email. Szybki podgląd firmy (z listy) i profil Customer 360 pokazują te same informacje: dane organizacji, sekcję **Osoby kontaktowe** (imię i nazwisko, stanowisko, e-mail, telefon, odnośnik do profilu osoby), pusty stan z akcją **Dodaj osobę kontaktową** oraz akcje **Utwórz lead** i **Utwórz projekt**. Błąd braku dostępu do kontaktów jest pokazany jako błąd, nie jako pusta lista.
- **Utwórz lead** otwiera formularz z uzupełnioną firmą i listą jej osób; osobę można wybrać albo pozostawić puste pole.
- **Utwórz projekt** działa zgodnie z zasadą PM-20: projekt powstaje wyłącznie z wygranej szansy (Won). Jeżeli firma nie ma widocznej wygranej szansy, akcja jest nieaktywna i wyjaśnia kolejność Lead → Opportunity → Won → Project. Lista wygranych szans i uprawnienia są pobierane z serwera w zakresie zalogowanej osoby. Wybór szansy tworzy projekt (albo otwiera istniejący; jedna szansa ma najwyżej jeden projekt, wymuszone unikalnym `sourceOpportunityId`).
- **Migracja starych e-maili firm** (`202612190001_remove_crm_company_email`): jeżeli firma miała dokładnie jedną osobę bez e-maila, adres firmy trafił do niej; w pozostałych przypadkach (brak osób, wiele osób, osoba ma już inny e-mail) adres zachowano w technicznej kolekcji `crmCompanyEmailMigrationReview` do decyzji administratora. Kolejka nie jest częścią modelu firmy i nie jest dostępna przez zwykłe endpointy CRM. Administrator może przypisać adres do wybranej osoby (tylko gdy nie ma ona innego e-maila) albo oznaczyć go jako nieaktualny; decyzja, osoba i czas są zapisane. Rollback odtwarza kolumnę i wartości nierozstrzygnięte; jeżeli adres został już ręcznie rozstrzygnięty, rollback odmawia wprost zamiast nadpisywać dane kontaktów.
- Panel kolejki pobiera stabilne strony po maksymalnie 100 wpisów aż do końca zbioru; licznik oczekujących i filtr statusu obejmują wszystkie strony.
- Uprawnienia: `crm.projects` (view/create) dla projektu oraz `crm.companyEmailMigration` (view/resolve) dla kolejki migracji. Oba są osobnymi zasobami przyznawanymi jawnie przez administratora; kolejka migracji nie jest widoczna w zwykłym modelu firmy.

## PRD delta (append to the PRD file in the Knowledge tab)

- Firma = organizacja bez e-maila; e-mail wyłącznie na osobie kontaktowej; wiele osób na firmę; kontakt może nie mieć firmy.
- Migracja legacy e-maili bez utraty danych: automatyczne przeniesienie tylko do jedynej osoby bez e-maila, kolejka przeglądu dla nierozstrzygniętych adresów, jawny konflikt rollbacku, ślad decyzji administratora.
- Kolejka legacy e-maili ładuje wszystkie strony po 100; licznik oczekujących i filtr statusu odnoszą się do całego zbioru.
- Podgląd firmy (lista) i Customer 360 to spójne centra relacji: osoby kontaktowe z linkami, dodawanie osoby, tworzenie leada z uzupełnioną firmą.
- Projekt wyłącznie z wygranej szansy; bez wygranej akcja wyjaśnia kolejność Lead → Opportunity → Won → Project; powtórzenie otwiera istniejący projekt.
- Poza zakresem: fikcyjna osoba dla ogólnego e-maila firmy, przenoszenie telefonu firmy, przebudowa istniejących leadów i szans, zmiany logiki NIP/REGON/KRS/VAT.
