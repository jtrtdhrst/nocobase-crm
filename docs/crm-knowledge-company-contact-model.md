# CRM Knowledge tab update — company and contact persons

The system documentation and current PRD in the project Knowledge base are maintained through the authorized `nb-studio` Knowledge commands. This file keeps the matching repository-side entry content.

## System documentation entry (update)

### Firma i osoby kontaktowe

- Firma (`crmCompanies`) jest wyłącznie organizacją: nie ma pola e-mail. Adres e-mail należy do konkretnej osoby (`crmContacts.email`) i jest edytowany na jej profilu. Zmiana danych firmy nigdy nie zmienia e-maila żadnej osoby.
- Jedna firma może mieć wiele osób kontaktowych. `crmContacts.companyId` pozostaje opcjonalne: kontakt bez firmy to klient prywatny (osoba fizyczna), kontakt z firmą to jej osoba.
- Lista firm nie ma kolumny Email, a formularz tworzenia i edycji firmy nie ma pola Email. Szybki podgląd firmy (z listy) i profil Customer 360 pokazują te same informacje: dane organizacji, sekcję **Osoby kontaktowe** (imię i nazwisko, stanowisko, e-mail, telefon, odnośnik do profilu osoby), pusty stan z akcją **Dodaj osobę kontaktową** oraz akcje **Utwórz lead** i **Utwórz projekt**. Błąd braku dostępu do kontaktów jest pokazany jako błąd, nie jako pusta lista.
- **Utwórz lead** otwiera formularz z uzupełnioną firmą i listą jej osób; osobę można wybrać albo pozostawić puste pole.
- **Utwórz projekt** działa zgodnie z zasadą PM-20: projekt powstaje wyłącznie z wygranej szansy (Won). Jeżeli firma nie ma widocznej wygranej szansy, akcja jest nieaktywna i wyjaśnia kolejność Lead → Opportunity → Won → Project. Lista wygranych szans i uprawnienia są pobierane z serwera w zakresie zalogowanej osoby. Wybór szansy tworzy projekt (albo otwiera istniejący; jedna szansa ma najwyżej jeden projekt, wymuszone unikalnym `sourceOpportunityId`).
- Szansa może być przypisana do firmy, kontaktu albo obu. Jeśli nie ma firmy, nazwa kontaktu jest klientem widocznym na karcie Kanban, w tabeli i na karcie mobilnej; wyszukiwanie znajduje szanse również po nazwie kontaktu. Gdy przypisano firmę i kontakt, jako klient wyświetla się firma.
- Formularz i API wymagają co najmniej jednej relacji firmy lub kontaktu przy tworzeniu szansy; można wskazać obie, ale nie można zapisać szansy bez żadnej.
- Przełączenie listy Won, Lost lub Wszystkie na Kanban usuwa filtr wyniku i wraca do aktywnego lejka w jednej zmianie adresu. Won i Lost pozostają wynikami, a nie kolumnami Kanban.
- **Migracja starych e-maili firm** (`202612190001_remove_crm_company_email`): jeżeli firma miała dokładnie jedną osobę bez e-maila, adres firmy trafił do niej; w pozostałych przypadkach (brak osób, wiele osób, osoba ma już inny e-mail) adres zachowano w technicznej kolekcji `crmCompanyEmailMigrationReview` do decyzji administratora. Kolejka nie jest częścią modelu firmy i nie jest dostępna przez zwykłe endpointy CRM. Administrator może przypisać adres do wybranej osoby (tylko gdy nie ma ona innego e-maila) albo oznaczyć go jako nieaktualny; decyzja, osoba i czas są zapisane. Rollback odtwarza kolumnę i wartości nierozstrzygnięte; jeżeli adres został już ręcznie rozstrzygnięty, rollback odmawia wprost zamiast nadpisywać dane kontaktów.
- Uprawnienia: `crm.projects` (view/create) dla projektu oraz `crm.companyEmailMigration` (view/resolve) dla kolejki migracji. Oba są osobnymi zasobami przyznawanymi jawnie przez administratora; kolejka migracji nie jest widoczna w zwykłym modelu firmy.

## PRD delta (append to the PRD file in the Knowledge tab)

- Firma = organizacja bez e-maila; e-mail wyłącznie na osobie kontaktowej; wiele osób na firmę; kontakt może nie mieć firmy.
- Migracja legacy e-maili bez utraty danych: automatyczne przeniesienie tylko do jedynej osoby bez e-maila, kolejka przeglądu dla nierozstrzygniętych adresów, jawny konflikt rollbacku, ślad decyzji administratora.
- Podgląd firmy (lista) i Customer 360 to spójne centra relacji: osoby kontaktowe z linkami, dodawanie osoby, tworzenie leada z uzupełnioną firmą.
- Projekt wyłącznie z wygranej szansy; bez wygranej akcja wyjaśnia kolejność Lead → Opportunity → Won → Project; powtórzenie otwiera istniejący projekt.
- Szansa może mieć firmę, kontakt albo obie relacje. Bez firmy kontakt jest klientem widocznym na karcie Kanban, w tabeli i na karcie mobilnej oraz jest uwzględniony w wyszukiwaniu; przy obu relacjach klientem pozostaje firma. Won i Lost są wynikami, nie kolumnami. Przejście z listy Won, Lost albo Wszystkie do Kanban jednym zapisem URL otwiera aktywny lejek i usuwa filtr wyniku; widok i filtry są zachowane po odświeżeniu i powrocie z podglądu.
- Poza zakresem: fikcyjna osoba dla ogólnego e-maila firmy, przenoszenie telefonu firmy, przebudowa istniejących leadów i szans, zmiany logiki NIP/REGON/KRS/VAT.
