# Ochrona danych osobowych i dostęp AI

## Zasada rozdziału danych

Nie szyfrujemy całego rekordu firmy ani opisu relacji handlowej. Rozdzielamy dwie kategorie:

1. **Dane identyfikujące osobę** — przechowywane w zaszyfrowanym Vault i niedostępne dla narzędzi AI.
2. **Nieidentyfikujący kontekst biznesowy firmy** — pozostaje zwykłym tekstem w bazie i może być udostępniany agentom AI przez jawne uprawnienie i allowlistę.

## Dane osobowe szyfrowane w bazie

Kolekcja `crmContactPrivateData` zawiera wyłącznie szyfrogram i metadane kryptograficzne. Cały ładunek jest szyfrowany AES-256-GCM:

- PESEL (`pesel`)
- data urodzenia (`dataUrodzenia`)
- rodzaj dokumentu tożsamości (`typDokumentuTozsamosci`)
- numer dokumentu tożsamości (`numerDokumentuTozsamosci`)
- numer paszportu (`numerPaszportu`)
- adres prywatny (`adresPrywatny`)
- telefon prywatny (`telefonPrywatny`)
- prywatny e-mail (`emailPrywatny`)
- numer rachunku bankowego (`numerRachunkuBankowego`)
- pozostałe identyfikatory (`pozostaleIdentyfikatory`)

W bazie nie ma osobnych kolumn plaintext z tymi wartościami. Każdy kontakt ma osobny losowy klucz danych DEK; DEK jest opakowany kluczem KEK spoza bazy. Nonce, tag uwierzytelniający i identyfikator klucza są zapisane obok szyfrogramu. Zmiana aktywnego KEK pozwala na rotację przez ponowne opakowanie DEK bez odszyfrowywania całego tekstu.

Kolekcja `crmContactPrivateData`:
- nie jest dodana do zwykłych endpointów CRUD,
- nie figuruje na liście kolekcji dopuszczonych przez `privacyGuardReadRecords`,
- nie jest dopuszczona do `/crmAgent/*`,
- nie ma polityki AI `ALLOW`.

Dostęp człowieka wymaga równocześnie uprawnienia do konkretnego kontaktu (`crm.contacts/view` lub `crm.contacts/edit`) i uprawnienia `crmContactPrivateData.access/read` albo `configure`. Odszyfrowanie odbywa się wyłącznie po stronie serwera. Każdy odczyt, zapis, nieudane odszyfrowanie i rotacja klucza zapisują zdarzenie audytowe bez wartości PII.

## Istniejące dane rejestrowe firmy

W tej wersji istniejące pola `crmCompanies.nip`, `regon` i `krs` pozostają w dotychczasowych kolumnach, ponieważ są używane przez rejestry i procesy weryfikacji firmy. Nie są przenoszone do PII Vault ani szyfrowane w spoczynku. AI Privacy Guard nie udostępnia ich domyślnie, a pola `nip` i `regon` są dodatkowo bezwarunkowo blokowane przez regułę nazwy pola. Oznacza to, że numer NIP jednoosobowej działalności nie jest w tej wersji zaszyfrowany w bazie, mimo że nie powinien trafić do narzędzi AI.

## Pozostałe standardowe pola kontaktu

Dotychczasowe `crmContacts.firstName`, `lastName`, `email` i `phone` pozostają w głównej kartotece CRM, ponieważ obecny interfejs, korespondencja i powiązania kontaktów z nich korzystają. Nie są jednak przekazywane modelom:
- domyślne globalne polityki AI ustawiają dla nich `REDACT`,
- sanitizer bezwarunkowo blokuje imiona, nazwiska, e-maile, telefony oraz pola o nazwach wskazujących na dane tożsamości, nawet gdy administrator omyłkowo ustawi `ALLOW`.

Ten etap szyfruje identyfikatory i prywatne dane dodatkowe. Nie wykonuje migracji istniejących standardowych pól kontaktu do ciphertext.

## Dane, które celowo pozostają czytelne i dostępne dla AI

Kolekcja `crmCompanyBusinessContext` przechowuje zwykły tekst, nie ciphertext. Zawiera wyłącznie opis firmy i jej procesu handlowego:

| Polski identyfikator | Etykieta pola |
|---|---|
| `celeBiznesowe` | Cele biznesowe |
| `problemyBiznesowe` | Problemy biznesowe |
| `potrzebyZakupowe` | Potrzeby zakupowe |
| `obecneRozwiazania` | Obecne rozwiązania |
| `konkurencja` | Konkurencja |
| `zakresBudzetu` | Zakres budżetu |
| `kryteriaZakupu` | Kryteria zakupu |
| `strukturaDecyzyjna` | Struktura decyzyjna (role, nie nazwiska) |
| `obiekcje` | Obiekcje |
| `historiaNegocjacji` | Historia negocjacji |
| `warunkiHandlowe` | Warunki handlowe |
| `warunkiUmowy` | Warunki umowy |
| `historiaRelacji` | Historia relacji |
| `nastepnyKrok` | Następny krok |
| `dataNastepnegoKontaktu` | Data następnego kontaktu |

Te pola mają globalną politykę AI `ALLOW` i są dostępne przez `privacyGuardReadRecords` po zwykłej autoryzacji CRM. Wartości tekstowe przechodzą jednak przez sanitizer wykrywający identyfikatory, numery PESEL, formaty dokumentów, numery telefonów, e-maile, IBAN i tokeny.

**Ważne ograniczenie:** regex nie rozpoznaje niezawodnie każdego imienia i nazwiska w dowolnym tekście. Dlatego w kontekście biznesowym opisujemy stanowiska i role (np. „dyrektor operacyjny”, „zarząd”), a nie imiona, nazwiska, prywatne dane kontaktowe ani numery dokumentów. Jeżeli wpiszesz takie informacje w zwykły opis, nie można zagwarantować ich wykrycia przez sam sanitizer.

## Klucze szyfrujące

Wygeneruj 32-bajtowy KEK, np. poleceniem `openssl rand -base64 32`. Konfiguracja środowiska:

```bash
PII_VAULT_KEYS_JSON='{"pii-2026-12":"WSTAW_KLUCZ_BASE64"}'
PII_VAULT_ACTIVE_KEY_ID='pii-2026-12'
```

W produkcji używaj sekretów wdrożeniowych lub KMS. Nie zapisuj KEK w repozytorium ani w bazie CRM. Nie usuwaj starego KEK, dopóki rotacja wszystkich rekordów z poprzedniego `keyId` nie zostanie zakończona i sprawdzona.

## Endpointy dla człowieka

- `GET /api/crmContactPrivateData/contacts/:contactId` — autoryzowany odczyt i odszyfrowanie.
- `PUT /api/crmContactPrivateData/contacts/:contactId` — walidacja, szyfrowanie i zapis.
- `POST /api/crmContactPrivateData/rotate-keys` — ponowne opakowanie kluczy DEK aktywnym KEK.
- `GET /api/crmCompanies/:companyId/businessContext` — odczyt kontekstu firmy.
- `PUT /api/crmCompanies/:companyId/businessContext` — zapis jawnego kontekstu biznesowego.

Żaden endpoint człowieka nie jest rejestrowany jako narzędzie AI.

## Granice ochrony

- Agentowe odczyty CRM przechodzą przez AI Data Privacy Guard; nowe PII Vault nie jest częścią dozwolonych kolekcji.
- Administrator systemu z dostępem do procesu aplikacji, kluczy środowiskowych/KMS lub surowej bazy może ominąć kontrolę aplikacyjną. Ogranicz jego dostęp także na poziomie infrastruktury i kont bazy danych.
- Szyfrowanie w spoczynku nie zastępuje TLS, kontroli dostępu, kopii zapasowych ani procedur zarządzania kluczami.
