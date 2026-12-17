# Szyfrowany kontekst biznesowy

Plugin NocoBase V3 przechowuje wewnętrzne informacje handlowe o firmach w postaci zaszyfrowanej.

## Pola kontekstu

- Cele biznesowe
- Problemy biznesowe
- Potrzeby zakupowe
- Obecne rozwiązania
- Konkurencyjni dostawcy
- Zakres budżetu
- Kryteria zakupu
- Proces decyzyjny
- Osoby decyzyjne
- Obiekcje
- Historia negocjacji
- Warunki handlowe
- Warunki umowy
- Notatki wewnętrzne
- Historia relacji
- Następny krok
- Data następnego kontaktu

Pola mają polskie etykiety, natomiast techniczne klucze są stabilnymi identyfikatorami ASCII (np. `celeBiznesowe`) używanymi przez API i bazę.

## Szyfrowanie i klucze

- AES-256-GCM z losowym 256-bitowym kluczem danych (DEK) na firmę.
- DEK jest opakowany kluczem KEK przechowywanym poza bazą.
- Nonce i tag uwierzytelniający są przechowywane oddzielnie.
- Associated Data wiąże zaszyfrowane dane z identyfikatorem firmy i wersją schematu.
- Zmiana aktywnego KEK oraz endpoint rotacji ponownie opakowuje DEK; stare KEK muszą pozostać dostępne do czasu zakończenia rotacji.

Wygeneruj 32-bajtowe klucze, np. `openssl rand -base64 32`. Konfiguracja środowiska:

```bash
BUSINESS_CONTEXT_VAULT_KEYS_JSON='{"vault-2026-12":"WSTAW_KLUCZ_BASE64"}'
BUSINESS_CONTEXT_VAULT_ACTIVE_KEY_ID='vault-2026-12'
```

W produkcji przechowuj te wartości w systemie sekretów wdrożeniowych lub KMS, nie w repozytorium i nie w bazie CRM. Nie uruchamiaj aplikacji bez skonfigurowanego klucza — operacje odczytu i zapisu zakończą się błędem.

## Uprawnienia i granice

- `businessContextVault.access/read`: prawo do odczytu i odszyfrowania.
- `businessContextVault.access/configure`: prawo do zapisu i rotacji.
- Każde żądanie wymaga dodatkowo istniejącego `crm.companies/view` albo `crm.companies/edit` dla konkretnej firmy.
- Kolekcje Vault nie są dodawane do ogólnych endpointów CRUD; nie istnieje narzędzie AI/MCP do ich odczytu.
- AI Data Privacy Guard pozostaje osobną warstwą redakcji danych wysyłanych do modeli; nie zastępuje szyfrowania w spoczynku.
- Dostęp administratora systemu do procesu aplikacji, zmiennych środowiskowych, KMS lub pliku bazy danych może ominąć kontrolę aplikacyjną. Ogranicz go na poziomie infrastruktury i kont bazy danych.

## API

- `GET /api/businessContextVault/companies/:companyId` — autoryzowany odczyt i odszyfrowanie.
- `PUT /api/businessContextVault/companies/:companyId` — szyfrowanie i zapis.
- `POST /api/businessContextVault/rotate-keys` — ponowne opakowanie DEK aktywnym KEK.

Żadne z tych API nie zwraca ciphertext ani kluczy klientowi.

## Weryfikacja

Uruchom w katalogu repozytorium: `pnpm --filter @nocobase/app-plugin-business-context-vault check`.
