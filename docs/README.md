# Documentation index

Start with the root [README](../README.md) for setup, project layout and validation commands. This index points to the source document for each topic; it does not duplicate those specifications.

## Product and interface

- [CRM product requirements](crm-prd.md)
- [Opportunity lifecycle and activity health](product/opportunities-pipedrive-lifecycle.md) — current implemented behavior
- [Planner and Google Calendar specification](planner-clickup-spec.md)
- [Keyboard number navigation](keyboard-number-navigation.md)
- [Design system](design-system.md)
- [Company data profile](profil-danych-firmy.md)

## Architecture, data and privacy

- [AI data privacy guard](ai-data-privacy-guard.md)
- [CRM knowledge: AI privacy boundary](crm-knowledge-ai-privacy-guard.md)
- [CRM knowledge: company and contact model](crm-knowledge-company-contact-model.md)
- [CRM knowledge: workspace integration](crm-knowledge-workspace-integration.md)
- [Signed intake lifecycle bridge](crm-intake-lifecycle-bridge-dod.md)

## Implementation briefs

- [PM brief status and CI coverage](requests/README.md)
- [PM-20: Lead → Opportunity → Project](requests/PM-20-lead-opportunity-project.md) — original acceptance specification, delivered in `main`
- [PM-22: activity health and stage UI](requests/PM-22-activity-health-stage-ui.md) — original acceptance specification, delivered in `main`

The PM briefs remain as traceability and acceptance history; the status index identifies the current code and browser tests.

## Operations

- [Deployment and release procedure](deployment.md)
- [Environment snapshot and startup checks](environment.md) — last verified 2026-12-13; recheck live state before using it
- [NocoBase Studio MCP notes](nocobase-studio-mcp.md)
