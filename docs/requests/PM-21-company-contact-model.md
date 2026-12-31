# PM-21 — Firma jako organizacja, e-mail wyłącznie na osobie kontaktowej

**Typ:** feature / migracja danych + API + UI + E2E  
**Priorytet:** P0  
**Zależność funkcjonalna:** akcja tworzenia Project z profilu firmy korzysta z PM-20. Model Company/Contact i migrację e-maili można implementować niezależnie.

## Problem

Obecny model przechowuje email zarówno na crmCompanies, jak i na crmContacts. To miesza adres organizacji z adresem konkretnej osoby. Docelowo firma nie ma własnego pola e-mail: może mieć wiele osób kontaktowych, a każda osoba ma własny e-mail i telefon.

## Docelowy model

- **crmCompanies** reprezentuje wyłącznie organizację.
- **crmContacts** reprezentuje konkretną osobę.
- **crmContacts.companyId** pozostaje nullable: kontakt może być osobą prywatną albo osobą przypisaną do firmy.
- Jedna firma może mieć wiele kontaktów.
- E-mail jest przechowywany wyłącznie w **crmContacts.email**; nie w crmCompanies.
- Nie tworzyć fikcyjnego kontaktu tylko po to, aby przechować ogólny e-mail firmy.
- Nie dodawać pola typu companyEmail, primaryEmail ani innego aliasu przywracającego e-mail na firmie.

## Migracja istniejących danych — nie zgubić adresów

Obecne rekordy **crmCompanies.email** mogą zawierać dane, których nie wolno po cichu skasować.

Dodać nową, niezmienną migrację:

1. Dla firmy z dokładnie jednym powiązanym kontaktem, którego email jest pusty, przenieść wartość firmy do tego kontaktu.
2. Jeśli ten kontakt ma już e-mail, nie nadpisywać go.
3. Dla firmy bez kontaktu albo z kilkoma kontaktami nie zgadywać, do kogo należy adres. Zachować nierozstrzygnięte wartości w technicznej kolekcji przeglądu migracji, np. **crmCompanyEmailMigrationReview** z polami companyId, snapshot nazwy firmy, legacyEmail, status, resolutionContactId, resolvedAt, resolvedBy.
4. Kolekcja przeglądu nie jest częścią bieżącego modelu firmy i nie może być dostępna przez zwykły endpoint CRM. Dostęp wyłącznie dla administratora / jawnej akcji administracyjnej.
5. Dodać możliwość przypisania nierozstrzygniętego adresu do wybranego kontaktu albo oznaczenia go jako nieaktualnego. Zachować ślad decyzji.
6. Dopiero po backfillu usunąć email z crmCompanies w tej samej migracji lub w kolejnej uporządkowanej migracji.
7. down musi odtworzyć kolumnę i przywrócić wartości firmowe, o ile nie zostały już zmienione w trakcie ręcznego rozstrzygania; konflikt rollbacku ma być jawny, nie nadpisywać danych kontaktów.

Migracja musi testować przypadki: zero kontaktów, dokładnie jeden pusty kontakt, jeden kontakt z już ustawionym e-mailem, wielu kontaktów i pusta wartość firmy.

## Backend i model klienta

- Usunąć email z **companyFields**, **companyWriteFields**, schematów walidacji firmy i typów **CrmCompany**.
- Każdy endpoint firmy ignoruje / odrzuca próbę zapisu email; nie może po cichu zapisywać pola poza kontraktem.
- **contactFields** i walidacja kontaktów nadal obsługują email.
- Sprawdzić wszystkie miejsca, które wybierają, renderują lub aktualizują company.email: companies.tsx, company-form.ts, customer-profile.tsx, formularze, listy, eksporty, test fixtures i API.
- Zmiana firmy nie może zmienić e-maila żadnego kontaktu automatycznie. E-mail kontaktu edytuje się na kontakcie.
- Zachować model relacji **crmClientRelationships**; firma i kontakt nadal mogą wspólnie reprezentować klienta Lead/Opportunity.

## UI — podgląd firmy jest centrum relacji

### Lista i szybki podgląd firmy

- Usunąć kolumnę Email z listy firm.
- Zarówno szybki podgląd z listy firm (obecny CrmDetailDialog), jak i profil Customer 360 mają być spójnymi punktami wejścia do relacji i konwersji; nie ograniczać tych akcji wyłącznie do osobnej strony profilu.
- Usunąć pole Email z formularza tworzenia i edycji firmy.
- W podglądzie firmy nie wyświetlać adresu e-mail firmy.
- Dodać sekcję **Osoby kontaktowe** z listą osób: imię i nazwisko, stanowisko, e-mail, telefon. Każda osoba prowadzi do swojego profilu.
- Jeśli firma nie ma kontaktów, pokazać pusty stan i akcję **Dodaj osobę kontaktową**.
- Nie ukrywać błędu braku dostępu do kontaktów jako pustej listy.

### Profil firmy / Customer 360

- Dla customerType=company wyświetlać osoby powiązane z firmą, nie pole email firmy.
- W obu podglądach dodać przycisk **Utwórz lead**, który otwiera formularz z uzupełnioną firmą i pozwala wybrać jedną z jej osób kontaktowych. Kontakt może pozostać pusty.
- Zachować istniejące notatki, sprawy, Opportunities i historię.

### Utworzenie Project

- Zgodnie z PM-20 Project nie powstaje bez wygranej Opportunity.
- W szybkim podglądzie i profilu firmy pokazać **Utwórz projekt**, jeżeli istnieje co najmniej jedna widoczna, wygrana Opportunity tej firmy.
- Po kliknięciu użytkownik wybiera źródłową wygraną Opportunity; jeśli już ma Project, otwórz istniejący.
- Jeśli nie ma wygranej Opportunity, akcja ma być nieaktywna lub zastąpiona jasnym wyjaśnieniem kolejności Lead → Opportunity → Won → Project. Nie dodawać endpointu omijającego ten warunek.
- Uprawnienia i listę wygranych Opportunities pobierać z serwera w zakresie bieżącego użytkownika; nie ufać filtrowaniu tylko po stronie klienta.

## Zakres poza zadaniem

- Nie zmieniać e-maili ani adresów na samodzielnych kontaktach prywatnych.
- Nie tworzyć fikcyjnej osoby kontaktowej dla firmy bez kontaktu.
- Nie przenosić telefonu firmy do kontaktu — użytkownik wskazał wyłącznie usunięcie e-maila z firmy.
- Nie przebudowywać automatycznie istniejących Leadów i Opportunities.
- Nie zmieniać NIP / REGON / KRS ani logiki lookupu VAT.

## Testy wymagane

### Unit / database

- Testy payloadów tworzenia i edycji firmy: email nie trafia do requestu.
- Test migracji up/down ze wszystkimi scenariuszami wymienionymi wyżej.
- Test unikalności, kluczy obcych i zachowania kontaktów bez firmy.
- Test, że migracja nie nadpisuje istniejącego e-maila kontaktu.

### Server integration

- Create/update Company nie przyjmuje email.
- Create/update Contact nadal przyjmuje i zwraca email.
- Dostęp do kontaktów firmy sprawdza widoczność firmy i kontaktów.
- Użytkownik bez zakresu do kontaktu nie otrzymuje jego e-maila przez profil firmy.
- Akcja Lead tworzy relację firmy i opcjonalnego kontaktu.
- Akcja Project respektuje PM-20: tylko widoczna wygrana Opportunity; brak możliwości utworzenia z aktywnej/przegranej szansy.
- Rozstrzygnięcie legacy email zapisuje kontakt i audyt bez wycieku do zwykłego endpointu Company.

### Playwright E2E

Dodać **tests/playwright/crm-company-contact-model.test.ts**:

1. Utworzyć firmę — formularz nie ma pola Email.
2. Otworzyć listę i szybki podgląd — nie ma kolumny ani pola Email firmy.
3. Utworzyć dwie osoby kontaktowe tej samej firmy z różnymi e-mailami.
4. W profilu firmy zobaczyć obie osoby, ich adresy i odnośniki do profili.
5. Zmienić e-mail jednej osoby; druga osoba i firma pozostają bez zmian.
6. Z profilu firmy uruchomić Utwórz lead; formularz ma wstępnie wskazaną firmę i listę jej kontaktów.
7. Bez Won Opportunity akcja Project wyjaśnia blokadę.
8. Po utworzeniu Won Opportunity, z profilu firmy wybrać tę szansę i utworzyć/otworzyć Project.
9. Zweryfikować widoki dla kontaktu prywatnego bez firmy.
10. Weryfikować uprawnienia: brak dostępu do osoby nie może ujawnić jej danych w Company 360.
11. Dla danych legacy uruchomić migrację i potwierdzić przeniesienie / kolejkę przeglądu bez utraty adresów.

## Definition of Done

- [ ] crmCompanies.email usunięte z aktywnego schematu, API, typów i UI.
- [ ] E-maile kontaktów pozostają edytowalne i widoczne zgodnie z uprawnieniami.
- [ ] Legacy company emails są przeniesione lub zachowane do ręcznego rozstrzygnięcia.
- [ ] Firma pokazuje listę osób kontaktowych.
- [ ] Podgląd firmy umożliwia rozpoczęcie Lead; Project wymaga Won Opportunity.
- [ ] Migracja up/down oraz testy regresji danych przechodzą.
- [ ] Playwright, testy server/client, typecheck, lint, test i build są zielone.
- [ ] Wskazany Playwright E2E jest uruchamiany jako wymagany krok PR CI na świeżej, izolowanej bazie; sama instrukcja lokalnego uruchomienia nie wystarcza.

## Uruchomienie testów

    pnpm test:e2e:app tests/playwright/crm-company-contact-model.test.ts
    pnpm test
    pnpm typecheck
    pnpm lint
    pnpm build
