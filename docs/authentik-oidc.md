# Logowanie OIDC przez Authentik

Aplikacja używa natywnego uwierzytelniania NocoBase 3 (Better Auth `genericOAuth()`, OIDC) w
`server/config/auth.ts`. Nie ma własnego pluginu ani własnego przepływu OAuth.

## Konfiguracja Authentik

W Authentik (obecnie `https://authentik.kompaszbiorek.pl`) utwórz aplikację OAuth2/OIDC typu confidential
dla CRM:

- slug aplikacji: `nocobase-crm`;
- issuer: `https://authentik.kompaszbiorek.pl/application/o/nocobase-crm/`;
- discovery: `https://authentik.kompaszbiorek.pl/application/o/nocobase-crm/.well-known/openid-configuration`;
- dozwolone scope: `openid`, `email`, `profile`;
- signing key: klucz RSA z JWKS (weryfikacja ID tokenu jest wymagana);
- redirect/callback URI: `APP_PUBLIC_ORIGIN` + ścieżka aplikacji + `/api/auth/callback/authentik`.
  Dla aplikacji pod `/crm/` na `https://nocobase-git-hooks.kompaszbiorek.pl` jest to dokładnie
  `https://nocobase-git-hooks.kompaszbiorek.pl/crm/api/auth/callback/authentik`.
  Dla aplikacji pod `/main/` na `http://localhost:13000` jest to
  `http://localhost:13000/main/api/auth/callback/authentik`.
  Dokładny adres dla wdrożenia pokazuje też Ustawienia systemowe › Konta › Uwierzytelnianie ›
  Single sign-on (OIDC) w NocoBase (`/settings/authentication/sso`).

Nazwa `nocobase-crm` jest tylko domyślną wartością issuer. Gdy aplikacja ma inny slug, ustaw
`AUTH_AUTHENTIK_ISSUER` na jej issuer z końcowym `/`. Adres discovery jest zawsze wyliczany z issuer, więc
nie może się z nim rozjechać.

## Zmienne środowiskowe (wyłącznie Coolify runtime env)

Nigdy nie zapisuj tych wartości w Git, `config.yml`, logach, opisie issue ani artefaktach.

| Zmienna                                  | Wymagana               | Znaczenie                                                                                          |
| ---------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------- |
| `AUTH_AUTHENTIK_CLIENT_ID`               | tak, razem z sekretem  | Client ID aplikacji OIDC.                                                                          |
| `AUTH_AUTHENTIK_CLIENT_SECRET`           | tak, razem z client ID | Sekret klienta; tylko runtime env Coolify.                                                         |
| `AUTH_AUTHENTIK_ISSUER`                  | nie                    | Issuer z końcowym `/`; domyślnie `https://authentik.kompaszbiorek.pl/application/o/nocobase-crm/`. |
| `APP_PUBLIC_ORIGIN` / `app.publicOrigin` | tak dla HTTPS          | Publiczny origin wdrożenia, z którego Better Auth buduje callback i redirect.                      |

Gdy brakuje pary client ID/sekret, logowanie przez Authentik pozostaje wyłączone, a aplikacja startuje z
samym logowaniem hasłem. Gdy ustawiona jest tylko jedna wartość albo issuer jest niepoprawny, walidacja
konfiguracji zatrzymuje start (`pnpm nocobase config check`). Ekran logowania pokazuje przycisk
„Kontynuuj z Authentik” tylko wtedy, gdy serwer opublikuje `authentik.enabled: true`; żaden sekret ani
client ID nie trafia do konfiguracji przeglądarki.

## Zachowanie bezpieczeństwa i uprawnień

- Tożsamość jest wiązana z issuerem i stabilnym `sub` z ID tokenu (`providerId` = `authentik`,
  `accountId` = `sub`), nie z e-mailem.
- `account.accountLinking.disableImplicitLinking: true`: logowanie OIDC nie przejmuje ani nie scala
  istniejącego konta po dopasowaniu e-maila. Istniejące konto można powiązać jawnie po zalogowaniu w
  Personal settings › Account › Account and security.
- ID token jest weryfikowany kryptograficznie z JWKS z discovery, łącznie z `issuer`, `audience`,
  ważnością i `nonce` (`requireIdTokenVerification: true`).
- Pierwsze logowanie tworzy zwykłe konto z domyślnym przypisaniem platformy `member`, które nie nadaje
  żadnych uprawnień biznesowych CRM. Role biznesowe przypisuje się jawnie w Administracja użytkownikami;
  zaproszenia i role użytkowników działają jak dotąd.
- Konto wyłączone jest odrzucane przy logowaniu (`ACCOUNT_DISABLED`), a jego istniejące sesje są
  unieważniane; gość bez sesji dostaje `401` z API i przekierowanie z UI.
- Lokalne logowanie hasłem administratora pozostaje włączone jako ograniczony dostęp awaryjny.
- Wylogowanie usuwa lokalną sesję i zwraca adres end-session z Authentik (`id_token_hint`), więc
  użytkownik może zakończyć też sesję u dostawcy tożsamości.

## MFA i odzyskiwanie dostępu

MFA jest konfigurowane po stronie Authentik (stage/flow wymagający TOTP lub WebAuthn dla aplikacji CRM).
NocoBase nie dodaje drugiego czynnika do OIDC. Odzyskanie konta w Authentik wymaga sprawnej wysyłki e-mail
(SMTP) lub skonfigurowanych kodów zapasowych. W tym środowisku nie było dostępu do panelu Coolify/Authentik,
a domena `authentik.kompaszbiorek.pl` nie rozwiązywała się publicznie, więc stan MFA i odzyskiwania w
Authentik pozostaje do potwierdzenia w panelu Authentik po uruchomieniu DNS.

## Weryfikacja

Lokalny przepływ OIDC (discovery, redirect, PKCE, state/nonce, wymiana kodu, weryfikacja ID tokenu,
ponowne logowanie, brak przejęcia konta po e-mailu, wyłączenie i ponowne włączenie konta, wylogowanie)
jest pokryty testem integracyjnym `tests/server/authentik-oidc.test.ts` na prawdziwej aplikacji i
fałszywym dostawcy OIDC. Konfigurację sprawdza `tests/server/authentik-config.test.ts` oraz
`pnpm nocobase config check`.

Publiczne E2E na wdrożonym SHA i publicznym HTTPS URL wymaga działającego DNS Authentik, sekretów w
Coolify i skonfigurowanej aplikacji OIDC; nie jest zaliczone, dopóki nie zostanie wykonane na tym
środowisku.
