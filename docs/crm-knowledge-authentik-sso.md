# CRM Knowledge tab update — Authentik OIDC sign-in

This file is the system-documentation entry to add to the CRM Knowledge tab (`/crm/knowledge`) together
with the PRD delta below. The run had no authorized session or API key for the deployed CRM app, so the
entry is delivered here and still needs to be added to the Knowledge tab.

## System documentation entry (add)

### Logowanie SSO przez Authentik (OIDC)

- Aplikacja używa natywnego mechanizmu NocoBase 3 (Better Auth `genericOAuth`, OIDC) zamiast własnego
  pluginu. Na ekranie logowania pojawia się przycisk „Kontynuuj z Authentik”, gdy skonfigurowano
  `AUTH_AUTHENTIK_CLIENT_ID`, `AUTH_AUTHENTIK_CLIENT_SECRET` i issuer w środowisku runtime Coolify.
  Hasłowe logowanie administratora pozostaje dostępem awaryjnym.
- Tożsamość użytkownika to issuer + `sub` z zweryfikowanego ID tokenu. Konto nie jest automatycznie
  łączone z istniejącym użytkownikiem CRM tylko dlatego, że ma ten sam e-mail; powiązanie odbywa się
  jawnie w Personal settings › Account › Account and security.
- Nowe konto z pierwszego logowania otrzymuje wyłącznie domyślne przypisanie platformy `member` bez
  uprawnień biznesowych CRM. Role biznesowe nadaje się jawnie w Administracja użytkownikami, jak przy
  zaproszeniach. Konto wyłączone nie zaloguje się i traci istniejące sesje; gość nie uzyska dostępu do
  API ani stron wymagających sesji.
- Wylogowanie kończy lokalną sesję i przekierowuje do end-session Authentik. Konfiguracja Authentik:
  issuer `https://authentik.kompaszbiorek.pl/application/o/nocobase-crm/`, scope `openid email profile`,
  callback `APP_PUBLIC_ORIGIN` + ścieżka aplikacji + `/api/auth/callback/authentik`. Szczegóły i zmienne
  środowiskowe: `docs/authentik-oidc.md`.
- MFA i odzyskiwanie konta należą do Authentik (TOTP/WebAuthn, SMTP/kody zapasowe); konfiguracja wymaga
  panelu Authentik i działającego DNS `authentik.kompaszbiorek.pl`, więc pozostaje do potwierdzenia
  operacyjnie.

## PRD delta (append to the PRD file in the Knowledge tab)

- Logowanie: hasło (z zachowanym dostępem awaryjnym administratora) oraz opcjonalne SSO OIDC przez
  Authentik z pełną weryfikacją ID tokenu i bez automatycznego łączenia kont po e-mailu.
- Uprawnienia: nowy użytkownik SSO ma domyślnie tylko rolę platformy `member` bez grantów CRM; role
  biznesowe są przypisywane jawnie. Wyłączony użytkownik i anonimowy gość nie mają dostępu przez UI ani API.
- Poza zakresem: wbudowane w NocoBase MFA (konfigurowane w Authentik), własny serwer OIDC, zmiana
  modeli CRM i polityki rejestracji.
