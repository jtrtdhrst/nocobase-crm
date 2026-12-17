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
