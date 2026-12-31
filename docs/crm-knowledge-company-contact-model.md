# CRM Knowledge tab update — company, contact persons and Customer 360

This file updates the existing company and contact-person documentation in the CRM Knowledge tab (`/crm/knowledge`). Apply it to that entry rather than creating a duplicate, and keep the PRD in that tab aligned with the shipped requirements below.

## System documentation entry (update)

### Firma i osoby kontaktowe

- Firma (`crmCompanies`) jest wyłącznie organizacją: nie ma pola e-mail. Adres e-mail należy do konkretnej osoby (`crmContacts.email`) i jest edytowany na jej profilu. Zmiana danych firmy nigdy nie zmienia e-maila żadnej osoby.
- Jedna firma może mieć wiele osób kontaktowych. `crmContacts.companyId` pozostaje opcjonalne: kontakt bez firmy to klient prywatny (osoba fizyczna), kontakt z firmą to jej osoba.
- Lista firm nie ma kolumny Email, a formularz tworzenia i edycji firmy nie ma pola Email. Szybki podgląd firmy (z listy) i profil Customer 360 pokazują te same informacje: dane organizacji, sekcję **Osoby kontaktowe** (imię i nazwisko, stanowisko, e-mail, telefon, odnośnik do profilu osoby), pusty stan z akcją **Dodaj osobę kontaktową** oraz akcje **Utwórz lead** i **Utwórz projekt**. Błąd braku dostępu do kontaktów jest pokazany jako błąd, nie jako pusta lista.
- **Utwórz lead** otwiera formularz z uzupełnioną firmą i listą jej osób; osobę można wybrać albo pozostawić puste pole.
- **Utwórz projekt** działa zgodnie z zasadą PM-20: projekt powstaje wyłącznie z wygranej szansy (Won). Jeżeli firma nie ma widocznej wygranej szansy, akcja jest nieaktywna i wyjaśnia kolejność Lead → Opportunity → Won → Project. Lista wygranych szans i uprawnienia są pobierane z serwera w zakresie zalogowanej osoby. Wybór szansy tworzy projekt (albo otwiera istniejący; jedna szansa ma najwyżej jeden projekt, wymuszone unikalnym `sourceOpportunityId`).
- **Migracja starych e-maili firm** (`202612190001_remove_crm_company_email`): jeżeli firma miała dokładnie jedną osobę bez e-maila, adres firmy trafił do niej; w pozostałych przypadkach (brak osób, wiele osób, osoba ma już inny e-mail) adres zachowano w technicznej kolekcji `crmCompanyEmailMigrationReview` do decyzji administratora. Kolejka nie jest częścią modelu firmy i nie jest dostępna przez zwykłe endpointy CRM. Administrator może przypisać adres do wybranej osoby (tylko gdy nie ma ona innego e-maila) albo oznaczyć go jako nieaktualny; decyzja, osoba i czas są zapisane. Rollback odtwarza kolumnę i wartości nierozstrzygnięte; jeżeli adres został już ręcznie rozstrzygnięty, rollback odmawia wprost zamiast nadpisywać dane kontaktów.
- Uprawnienia: `crm.projects` (view/create) dla projektu oraz `crm.companyEmailMigration` (view/resolve) dla kolejki migracji. Oba są osobnymi zasobami przyznawanymi jawnie przez administratora; kolejka migracji nie jest widoczna w zwykłym modelu firmy.

### Profil Customer 360 i relacje firmy

- Profil `/crm/customers/:customerType/:customerId` używa istniejącej firmy lub osoby. W jednym miejscu pokazuje dane klienta, osoby firmy, szanse, projekty, historię leadów, zadania i spotkania, e-maile, załączniki, notatki/decyzje/ustalenia, sprawy prawne, ostatnie działania oraz chronologiczną oś relacji.
- Sekcje pokazują wczytywanie, błąd albo brak danych osobno. Lista projektów jest odczytywana niezależnie od danych profilu. Błąd odczytu firmy albo jej osób jest widoczny jako błąd, nigdy jako brak osób.
- **Utwórz lead** przechodzi do formularza z wybraną firmą. **Utwórz projekt** pozwala wybrać widoczną wygraną szansę i tworzy projekt albo otwiera już istniejący. Bez wygranej szansy akcja jest nieaktywna i wyjaśnia kolejność Lead → Opportunity → Won → Project.
- Z profilu można dodać osobę kontaktową, notatkę, decyzję, ustalenie, spotkanie, e-mail lub załącznik do 20 MB. Kliknięcie powiązanego wpisu otwiera drawer rekordu; dozwolone usuwanie i pobieranie wykonuje się z tego drawera, a profil odświeża się po zmianie.
- Widoczne teksty Customer 360 są dostępne po angielsku, chińsku i polsku. Widok mieści się na ekranie 1440 px i 390 px, działa w jasnym i ciemnym motywie oraz obsługuje klawiaturę i dotyk.

## PRD delta (update the matching requirements in the PRD file in the Knowledge tab)

- Firma = organizacja bez e-maila; e-mail wyłącznie na osobie kontaktowej; wiele osób na firmę; kontakt może nie mieć firmy.
- Migracja legacy e-maili bez utraty danych: automatyczne przeniesienie tylko do jedynej osoby bez e-maila, kolejka przeglądu dla nierozstrzygniętych adresów, jawny konflikt rollbacku, ślad decyzji administratora.
- Podgląd firmy (lista) i Customer 360 to spójne centra relacji: osoby kontaktowe z linkami, dodawanie osoby, tworzenie leada z uzupełnioną firmą.
- Projekt wyłącznie z wygranej szansy; bez wygranej akcja wyjaśnia kolejność Lead → Opportunity → Won → Project; powtórzenie otwiera istniejący projekt.
- Customer 360 ma niezależne stany wczytywania, błędu i pustki dla sekcji, a kontakty są pokazane jako błąd, gdy ich odczyt się nie powiedzie. Powiązane rekordy otwierają się w drawerze.
- Formularze profilu obsługują notatki, decyzje, ustalenia, spotkania, e-maile i załączniki do 20 MB; usunięcie rekordu albo pobranie załącznika odbywa się w drawerze.
- Teksty profilu, relacji firmy, formularzy i drawera są kompletne w en-US, zh-CN i pl-PL; interakcje działają klawiaturą i dotykiem na szerokim i wąskim ekranie oraz w obu motywach.
- Poza zakresem: fikcyjna osoba dla ogólnego e-maila firmy, przenoszenie telefonu firmy, przebudowa istniejących leadów i szans, zmiany logiki NIP/REGON/KRS/VAT.
