# Briefy PM i status

Ten katalog przechowuje kryteria akceptacji dla dwóch zmian, które są już obecne na `main`. Specyfikacje pozostają jako historia wymagań; nie są listą otwartych zadań. Aktualny kod i testy są źródłem prawdy o działaniu aplikacji.

| ID | Status | Kod | Playwright E2E |
| --- | --- | --- | --- |
| PM-20 | Wdrożone; E2E jest wymaganym krokiem CI | [widok projektów](../../client/pages/crm/projects.tsx), [migracja](../../database/main/migrations/202612190001_create_crm_projects.ts) | [Lead → Opportunity → Project](../../tests/playwright/crm-lead-opportunity-project.test.ts) |
| PM-22 | Wdrożone; E2E jest wymaganym krokiem CI | [wspólna logika wskaźnika](../../client/pages/crm/opportunity-board-utils.ts), [widok Opportunities](../../client/pages/crm/opportunities.tsx) | [wskaźnik aktywności](../../tests/playwright/crm-opportunity-activity-indicator.test.ts) |

## Obowiązkowa walidacja PR

Workflow [NocoBase Studio CRM Test](../../.github/workflows/nb-studio-crm-test.yml) wykonuje:

1. `pnpm typecheck` i `pnpm test`;
2. instalację Chromium dla Playwright;
3. E2E firmy i kontaktów, wskaźnika aktywności oraz ścieżki Lead → Opportunity → Project — każdy na świeżej, tymczasowej bazie SQLite;
4. `pnpm build --target linux-x64 --tar`.

Samo dodanie pliku Playwright nie włącza go do bramki CI. Każdy nowy scenariusz, który ma blokować PR, musi zostać jawnie dopisany do workflow i musi przejść na jego końcowym SHA.

## Pozostałe źródła wiedzy

Model firmy i kontaktu opisuje [notatka CRM Knowledge](../crm-knowledge-company-contact-model.md). Pełny indeks znajduje się w [indeksie dokumentacji](../README.md).
