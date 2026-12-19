# NocoBase Studio MCP — dokumentacja i lista narzędzi

> Źródło: `nb-studio --help` (wersja 1.0.0-beta.98, serwer https://nocobase-git-hooks.kompaszbiorek.pl/main).
> Ten plik jest bazą dla przyszłego MCP serwera NocoBase Studio.

## Globalne flagi

| Flaga | Opis |
|-------|------|
| `--json` | Wynik jako jeden dokument JSON (cli-envelope). |
| `--profile <name>` | Działa jak wskazany profil. |
| `-y, --yes` | Bez pytań. |
| `--dry-run` | Bez zmian (gdzie serwer wspiera). |
| `-q, --quiet` | Tylko to, co skrypt potrzebuje. |
| `--no-color` | Bez kolorów. |

## Logowanie

```bash
printf %s "$KEY" | nb-studio login --server "$URL" --api-key-stdin
nb-studio whoami --json
```

## Grupy narzędzi (topics)

### access — role, członkowie, klucze org
- `access catalog`
- `access me`
- `access member list`
- `access member update`
- `access org-key create / delete / disable / enable / events / get / list / rotate / scope-options / scope set / update`
- `access role create / delete / get / list / update`
- `access settings get / set`

### agent — agenci, modele, akcje
- `agent action list`
- `agent brief`
- `agent create / get / history / list / list-all / model list / update`

### api-key — klucze API użytkownika
- `api-key create / delete / list / rotate / scope-objects / scope-options`

### app — aplikacje (CRM)
- `app config get / set`
- `app create / delete / deploy / ensure / get / list / logs / restart / rollback / start / stop / update`
- `app env list / set / unset`

### attachment — pliki
- `attachment delete / get / upload`

### board — kolejka agentów
- `board failed-run decide / get / issue-work / start / wait`

### build — CI, repozytoria, statusy
- `build ci connection / environments / get / remove / rotate / setup / workflows`
- `build list`
- `build repo get / list / set`
- `build status`
- `build workflow`

### check — raporty commitów
- `check report`

### comment — komentarze
- `comment delete / react / resolve / unreact / unresolve / update`

### commit — checks
- `commit checks`

### conversation — czat, wiadomości, linki
- `conversation attachment upload`
- `conversation create / delete / get / link add / link list / link remove / list`
- `conversation message list / queue / send / withdraw`
- `conversation preferences get / update`
- `conversation settings get / update`
- `conversation stop / switch-runner / update / usage`

### deploy — wdrożenia
- `deploy / cancel / get / list / logs / reopen-suggestion decide`
- `deploy request / approve / cancel / get / list / reject`
- `deploy status`

### env — środowiska
- `env check / create / delete / driver list / get / list / update`
- `env var declared / list / set / unset`

### follow-up — śledzenie issues
- `follow-up follow / following / list / unfollow`

### git — autoryzacje, połączenia, repozytoria, SSH
- `git authorization delete / list / poll / start / use-token`
- `git connection create / delete / list / reach / ssh-address / ssh-check / ssh-host-keys / ssh-key / update / usage`
- `git project get / set`
- `git repo create / list`
- `git resource get / repair-webhook / reported-checks / update`
- `git ssh-key create / list / regenerate / remove / rename`
- `git status`

### inbox — skrzynka
- `inbox delete / list / mark-all-read / mark-read / mark-unread / pending / unread-count / waiting`

### issue — issues, komentarze, zależności, spec
- `issue activity list`
- `issue attachment add / download / list`
- `issue comment add / list`
- `issue create / decisions / delete / dependency add / remove / executor list / get / handoff accept / get / reject / progress / quota-wait agents / branches / change-agent / change-runner / restore / runs / search / skill list / reset / set / spec clear / get / set / status list / subscribe / unsubscribe / update`

### kb — wiedza
- `kb doc access get / archive / create / index / move / permission get / set / reparse / replace-file / restore / update / upload / verify / version get / list`
- `kb download / list / read / search / subject list / tree`

### label — etykiety
- `label create / delete / list / update`

### memory — pamięć projektu
- `memory get / list / read`

### model — ceny, usage
- `model price get / set`
- `model usage`

### pr — pull requests
- `pr check-merge / checks / link / list / mark-merged / merge / refresh / suggestion dismiss / unlink / update`

### preview — podglądy
- `preview down / list / logs / preference set / retry / status`

### project — projekty, członkowie, ustawienia
- `project create / delete / get / invitation create / list / resend / revoke / issue-default-skills list / set / list / location add / member add / candidates / remove / resource add / remove / update / settings get / update / setup create / get / skills list / task-default-skills get / set / update / workflow show`

### project-manager — PM
- `project-manager get / start / update`

### registry — rejestry obrazów
- `registry check / create / delete / get / list / update`

### release — releasy
- `release config-template / download / download-link / get / hub-counts / image / list / mark-production / pending / permissions / pipeline / promote / show / unreleased / update / upload / variables / versions`

### report — raporty
- `report agents / attention / delivery / metrics / projects / usage`

### run — uruchomienia
- `run brief / cancel / events / get / list / request confirm / get / list / reject / run-as-me / withdraw / retry / workspace reset`

### runtime — runnery
- `runtime delete / get / list / model clear / quota clear / revoke / runs / token create / list / update / work / workspaces`

### session — sesje My Agent
- `session context / work`

### skill — skille
- `skill attachment get / set / create / delete / export / file get / get / import / list / update / upload / version get / list / restore`

### studio deploys — wdrożenia Studio
- `studio deploys apps version-summary list`
- `studio deploys deployment-records create / list`
- `studio deploys pending-version-tasks list`
- `studio deploys release-lines get / publish-target list / set / tags list`
- `studio deploys version-artifacts create`
- `studio deploys version-environments list`
- `studio deploys version-pipelines list`
- `studio deploys version-progress list`
- `studio deploys versions artifacts list / deployments list / get / list / tasks list`

### test-env — środowiska testowe
- `test-env list`

### user — użytkownicy
- `user create / delete / disable / enable / invitation create / delete / list / resend / list / options / preference delete / list / set / update / reset-password / revoke-sessions / role-scope set / update / get`

### users — pojedynczy użytkownik
- `users get`

### variable — zmienne
- `variable audit list / delete / list / reveal / set`

### Inne top-level
- `acp` — sesje agenta na komputerze
- `logs` — eksport logów
- `profile` — profile serwerów
- `skills` — instalacja skilli CLI
- `completion` — skrypt uzupełniania
- `docs` — dokumentacja komendy
- `login / logout / update / whoami`

## Przetestowane akcje (E2E)

| Akcja | Komenda | Wynik |
|-------|---------|-------|
| whoami | `nb-studio whoami --json` | ✅ ok |
| login (personal key) | `printf %s "$KEY" \| nb-studio login --server $URL --api-key-stdin` | ✅ ok |
| login (unscoped key) | j.w. | ✅ ok |
| release versions | `nb-studio release versions --project 402450693488640 --q 94a4d4a --json` | ✅ ok (zwraca release ID) |
| mark-production (session) | `nb-studio release mark-production --project ... --release ... --note ... --json` | ✅ ok:true |
| mark-production (unscoped key) | j.w. | ✅ ok:true |
| app get | `nb-studio app get crm --json` | ✅ ok |
| app start | `nb-studio app start crm --json` | ✅ ok |
| api-key create | `nb-studio api-key create --name mark-prod-full --permissions null --json` | ✅ ok (secret zwrócony) |
| build status | `nb-studio build status --app crm ...` | ✅ ok |
| deploy | `nb-studio deploy --app crm ...` | ✅ ok (E2E w CI) |
| app list | `nb-studio app list --json` | ✅ ok (4 apps) |
| release list | `nb-studio release list crm --json` | ✅ ok (20 releases) |
| env list | `nb-studio env list --json` | ✅ ok |

## Uwagi dla przyszłego MCP

- Wszystkie komendy zwracają envelope `{ schemaVersion, ok, command, status, result, warnings }`.
- `--json` jest wymagane do parsowania w MCP.
- Dla operacji zapisu używaj `--yes` aby uniknąć promptów.
- Klucz API musi być nieskopowany (permissions null) dla `mark-production`.
- Profile: `--profile <name>` dla wielu serwerów.
- Serwer: `https://nocobase-git-hooks.kompaszbiorek.pl/main`.
