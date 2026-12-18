# CRM — pakiet zadań do delegowania

Ten katalog zawiera trzy samodzielne briefy implementacyjne. Każdy ma kryteria API, bezpieczeństwa, migracji i Playwright E2E.

| ID | Branch | Zakres | Zależności |
|---|---|---|---|
| PM-20 | agent/PM-20-lead-opportunity-project | Spójny lejek Lead → Opportunity → Project | Wdrażać po PR #38 |
| PM-21 | agent/PM-21-company-contact-model | Firma bez e-maila, osoby kontaktowe, akcje z podglądu firmy | Model niezależny; akcja Project wymaga PM-20 |
| PM-22 | agent/PM-22-activity-health-stage-ui | Kropka aktywności, typ i termin po kliknięciu, jeden widoczny etap | Po PR #38 i PR #39 |

## Kolejność wdrażania

1. **PR #38 i PR #39** — istniejące zmiany Pipedrive: pipeline Opportunities i kategorie aktywności Tasks. To są zależności, nie należy implementować tych samych rzeczy drugi raz.
2. **PM-20** — domknięcie procesu sprzedażowego i utworzenie modułu Projects. Project może powstać wyłącznie z wygranej Opportunity.
3. **PM-21** — refaktor Company/Contact może iść równolegle; końcowe akcje Project w podglądzie firmy wymagają modelu z PM-20.
4. **PM-22** — wskaźnik aktywności oraz usunięcie duplikacji etapu po połączeniu PR #38 i #39.

PM-21 i PM-20 mogą być delegowane równolegle pod warunkiem, że PM-21 nie implementuje własnej encji Project ani alternatywnego endpointu konwersji. Integrację przycisku Project wykonuje na końcu przez API z PM-20.

## Ważna luka w obecnym CI E2E

Obecny workflow **NocoBase Studio CRM Test** uruchamia typecheck, Vitest i build, ale nie uruchamia Playwright. Workflow preview buduje/deployuje aplikację, ale również nie wykonuje scenariuszy Playwright. Dlatego każdy z trzech feature PR-ów ma dodać swój wskazany test do wymaganego kroku CI przez **pnpm test:e2e:app tests/playwright/<plik>** (świeża, tymczasowa baza SQLite). Nie uznawać E2E za zaliczone po samym dodaniu pliku testowego ani po lokalnej instrukcji w opisie PR.

## Zasada ukończenia

Pliki PM-20/21/22 są briefami, a nie deklaracją, że funkcjonalność już istnieje. Każdy agent implementujący ma dopisać kod, migrację i wskazane testy do swojej gałęzi, przejść DoD oraz zaktualizować PR. Test E2E musi przejść na świeżej, odizolowanej aplikacji — screenshot i sam test endpointu nie wystarczają.

Wspólne wymagania repozytorium: **AGENTS.md**, **.agents/rules/crm.md**, **.agents/rules/agent-delivery-quality.md** i wzorzec testów w **tests/playwright/**.
