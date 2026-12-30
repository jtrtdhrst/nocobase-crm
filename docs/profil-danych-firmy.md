# Profil firmy i dane wywiadu gospodarczego

Ten moduł rozszerza istniejący rekord `crmCompanies`. Nie tworzy drugiej bazy kontrahentów i nie duplikuje pól NIP, REGON, KRS ani danych z białej listy VAT.

## Pola profilu firmy

| Etykieta w CRM                  | Klucz techniczny    | Źródło / sposób uzupełniania |
| ------------------------------- | ------------------- | ---------------------------- |
| Nazwa prawna                    | `legalName`         | KRS / CEIDG / REGON          |
| Nazwa handlowa                  | `tradingName`       | CEIDG / źródła firmowe       |
| Status działalności             | `businessStatus`    | CEIDG / KRS / REGON          |
| Data rozpoczęcia działalności   | `businessStartDate` | CEIDG / REGON                |
| Data zakończenia działalności   | `businessEndDate`   | CEIDG / REGON                |
| Główny kod PKD                  | `primaryPkdCode`    | CEIDG / REGON                |
| Pozostałe kody PKD              | `pkdCodes`          | CEIDG / REGON                |
| Adresy wykonywania działalności | `activityAddresses` | CEIDG / REGON                |

Istniejące pola `name`, `nip`, `regon`, `krs`, `legalForm`, `vatStatus`, `workingAddress` i `residenceAddress` pozostają bez zmian. Klucze techniczne są w stylu camelCase używanym w tym repozytorium; etykiety widoczne w polskim interfejsie są po polsku.

`pkdCodes` i `activityAddresses` są listami JSON. `pkdCodes` przechowuje kody PKD jako tablicę tekstów (np. `["6201Z","6202Z"]`), a `activityAddresses` pełne adresy wykonywania działalności, po jednym adresie w elemencie. W formularzu firmy kody wpisuje się po jednym w wierszu lub oddzielone przecinkami, a adresy po jednym w wierszu; szczegóły firmy pokazują obie listy. Wartości są przycinane, a puste pozycje pomijane.

## Walidacja NIP i automatyczne uzupełnianie danych

NIP pozostaje polem opcjonalnym. Pusty NIP jest dozwolony, ale każda niepusta
wartość musi przejść walidację przed zapisem.

### Walidacja przed zapisem

- Formularze tworzenia i edycji firmy normalizują NIP przez usunięcie spacji
  i łączników; do API i bazy trafia wyłącznie 10 cyfr.
- Walidacja sprawdza długość oraz polską sumę kontrolną NIP (wagi:
  6, 5, 7, 2, 3, 4, 5, 6, 7; suma modulo 11 musi być równa ostatniej cyfrze,
  a reszta 10 oznacza niepoprawny NIP).
- Niepoprawny NIP blokuje wysłanie formularza. Użytkownik dostaje błąd
  przypisany bezpośrednio do pola NIP, bez zamykania formularza i bez zapisu
  części danych.
- Ta sama walidacja działa po stronie serwera we wszystkich ścieżkach create
  i update. Nie można jej ominąć przez bezpośrednie wywołanie API ani inny
  formularz. API zwraca błąd walidacji wskazujący pole nip.
- NIP jest nadal unikalny zgodnie z istniejącym ograniczeniem; konflikt
  duplikatu ma czytelny komunikat przy polu.

### Pobieranie danych po zmianie NIP

- Po wpisaniu lub zmianie NIP formularz uruchamia lookup dopiero po
  przejściu walidacji sumy kontrolnej. Korzysta z istniejącego mechanizmu
  weryfikacji/rejestru firmy i dostępnych providerów (w szczególności
  istniejącej integracji białej listy VAT); nie tworzy drugiej kartoteki
  firm ani fikcyjnego konektora CEIDG/REGON.
- Pobrane wartości uzupełniają odpowiednie istniejące pola firmy, o ile
  źródło rzeczywiście zwróciło daną wartość: nazwę, nazwę prawną i handlową,
  REGON, KRS, formę prawną, status, daty działalności, PKD, adresy i status
  VAT. Brak pola w odpowiedzi nie może nadpisywać istniejącej wartości
  pustą wartością.
- Lookup nie nadpisuje pól, które użytkownik już edytował - ani przed
  rozpoczęciem pobierania, ani w jego trakcie. Wartość wpisana ręcznie ma
  pierwszeństwo nad odpowiedzią rejestru.
- Formularz pokazuje stan pobierania oraz czytelny wynik lookupu. Błąd
  dostawcy lub brak rekordu nie blokuje zapisu poprawnego składniowo NIP-u;
  użytkownik może uzupełnić dane ręcznie. Nie wolno prezentować nieudanych
  ani niepotwierdzonych danych jako pobranych.
- Odpowiedź asynchroniczna może uzupełnić formularz tylko wtedy, gdy dotyczy
  nadal aktualnego, znormalizowanego NIP-u. Wynik dla poprzedniej wartości
  nie może nadpisać danych po kolejnej zmianie pola.

### Usunięcie lub zmiana NIP

- Wyczyszczenie NIP usuwa dane profilu automatycznie pobrane na podstawie
  tego NIP-u oraz ich oznaczenia pochodzenia. Operacja jest zapisywana
  atomowo razem z wyczyszczeniem pola NIP.
- Zmiana NIP-u usuwa poprzednie wartości pochodzące z poprzedniego lookupu,
  a następnie może uzupełnić pola wynikiem dla nowego NIP-u. Nie mogą
  pozostać dane rejestrowe poprzedniej firmy.
- System trwale rozróżnia wartości pobrane automatycznie od wartości
  wpisanych lub później poprawionych ręcznie. Usunięcie NIP-u czyści pola
  oznaczone jako pochodzące z lookupu, ale nie kasuje ręcznych zmian ani
  niezależnych danych, które nie pochodzą z tego NIP-u.
- Czyszczenie działa także podczas edycji istniejącego rekordu po ponownym
  otwarciu formularza; nie może opierać się wyłącznie na stanie lokalnym
  bieżącej sesji.

### Definition of Done

- [x] Testy jednostkowe NIP obejmują poprawną sumę kontrolną, błędną sumę,
      nieprawidłową długość, niedozwolone znaki, format ze spacjami /
      łącznikami oraz pustą wartość.
- [x] Formularz tworzenia i edycji blokuje submit dla błędnego NIP-u i
      pokazuje błąd przy polu.
- [x] Serwer odrzuca błędny NIP przy create i update; poprawny NIP jest
      normalizowany do 10 cyfr, a duplikat jest obsługiwany zgodnie z
      istniejącym ograniczeniem.
- [x] Testy lookupu sprawdzają automatyczne uzupełnienie pól, brak
      nadpisywania wartości pustymi danymi, błąd dostawcy, zmianę NIP-u
      podczas trwającego żądania i ochronę przed spóźnioną odpowiedzią.
- [x] Testy potwierdzają, że usunięcie NIP-u czyści utrwalone dane
      pochodzące z lookupu, ale zachowuje wartości ręczne i dane z innych
      źródeł.
- [ ] Playwright E2E przechodzi przez utworzenie firmy, edycję NIP-u,
      pobranie danych, odrzucenie błędnego NIP-u i usunięcie NIP-u.
- [x] Przechodzą typecheck, lint, testy dotkniętych modułów, kontrola OpenAPI
      oraz build.

## Nowe kolekcje

### `crmCompanySourceSyncs` — status synchronizacji źródeł

- `companyId`: firma w CRM.
- `source`: `ceidg`, `regon`, `crbr`, `wl`, `vies`, `ted`, `bzp`, `rdf`.
- `status`, `lastAttemptAt`, `lastSuccessAt`, `nextSyncAt`.
- `recordsFetched`, `checksum`, `requestId`, `lastErrorCode`.

Nie zapisujemy pełnych surowych odpowiedzi API ani tokenów. Błędy przechowujemy jako kody techniczne bez treści odpowiedzi.

### `crmCompanyFinancialSnapshots` — dane finansowe

- Rok obrotowy, typ sprawozdania, okres sprawozdawczy.
- Przychody, wynik operacyjny, wynik netto.
- Aktywa, zobowiązania, kapitał własny, środki pieniężne.
- Waluta, zatrudnienie, data złożenia i źródłowy dokument.

Kwoty są liczbami całkowitymi w najmniejszych jednostkach waluty (np. grosze), aby uniknąć błędów zmiennoprzecinkowych. RDF jest źródłem dokumentów; moduł nie zakłada istnienia publicznego API RDF do masowego pobierania.

### `crmCompanyProcurementEvents` — przetargi i kontrakty

- Źródło `ted` / `bzp`, identyfikator ogłoszenia i rola firmy.
- Przedmiot zamówienia, zamawiający, dostawca, NIP-y, kody CPV.
- Szacowana wartość, wartość kontraktu, waluta.
- Publikacja, termin składania ofert, udzielenie zamówienia i adres ogłoszenia.

Rola firmy jest jawna: `buyer`, `supplier`, `winner` lub `participant`. Jeden rekord może reprezentować tę samą firmę w tym samym postępowaniu w innej roli.

## Bezpieczeństwo i dostęp

Nowe kolekcje nie są dodawane do zwykłych endpointów CRUD. Odczyt jest udostępniony przez endpoint profilu firmy, który najpierw sprawdza prawo użytkownika do odczytu nadrzędnego rekordu `crmCompanies`, a dopiero później pobiera powiązane dane.

Dane beneficjentów CRBR i wewnętrzny kontekst handlowy nie są umieszczane w tych publicznie dostępnych kolekcjach. Szczegóły osobowe i poufne należą do osobnego, szyfrowanego Vault.

## API

`GET /api/crmCompanies/:id/intelligence`

Zwraca `sourceSyncs`, `financialSnapshots` i `procurementEvents` wyłącznie dla firmy, do której użytkownik ma dostęp przez uprawnienie CRM `crm.companies/view`.

## Granice obecnego zakresu

Migracja i endpoint przygotowują trwały, ujednolicony model przechowywania. Nie udają, że każdy dostawca ma już gotowy konektor: CEIDG, REGON, CRBR, TED i BZP wymagają osobnych adapterów i sekretów/limitów zgodnie z dokumentacją. WL pozostaje obsługiwany przez istniejący provider i istniejące endpointy CRM.
