# Segmentacja poczty: zapytania ofertowe, Leads i zwykłe e-maile — DoD

## Cel i reguła biznesowa

Moduł Mail i proces pozyskiwania Leadów to dwie różne rzeczy. Nie każdy e-mail jest Leadem ani szansą sprzedaży. Klasyfikujemy intencję wiadomości, a nie sam fakt otrzymania e-maila.

- Zwykła korespondencja pozostaje w Mail i nie tworzy rekordu Lead ani Opportunity.
- E-mail będący rzeczywistym zapytaniem o usługę prawną może utworzyć Lead ze źródłem `email`.
- E-mail niejednoznaczny wymaga decyzji pracownika i nie może automatycznie tworzyć Opportunity.
- Dopiero zakwalifikowane zapytanie e-mailowe może zostać przekształcone w Opportunity przez istniejący proces Lead → Opportunity.

Publiczny formularz WWW z gałęzi `feat/public-legal-intake-to-opportunity` jest odrębnym, jednoznacznym kanałem „zapytania ofertowego”: jego poprawny submit tworzy Lead i Opportunity w ramach jednego zgłoszenia. Zwykła skrzynka nie może naśladować tego zachowania dla każdej otrzymanej wiadomości.

## Zakres implementacji

1. Zmapować realny przepływ NocoBase Mail → `crmLeadInboxSource` / `crm.mail-lead-captured` i ustalić, gdzie aktualnie powstaje Lead. Nie dodawać drugiego listenera i nie dublować mechanizmu synchronizacji.
2. Dodać rozróżnienie intencji: `offer_request`, `general_message`, `needs_review`. Kanał nadal jest osobnym polem, np. `intakeSource=email`.
3. Zasady:
   - `offer_request`: nadawca jednoznacznie pyta o poradę, wycenę, ofertę lub wykonanie konkretnej usługi prawnej. Utworzyć Lead ze źródłem `email`, referencją do wiadomości i stanem oczekującym na decyzję/kwalifikację.
   - `general_message`: odpowiedź w istniejącym wątku, newsletter, powiadomienie, faktura, korespondencja administracyjna lub inny e-mail bez intencji kupienia usługi. Pozostaje tylko w Mail.
   - `needs_review`: intencja jest niejasna. Pozostaje w Mail i trafia do kolejki „Wymaga kwalifikacji”; przed decyzją nie tworzyć Opportunity.
4. Opportunity dla zapytania pochodzącego z e-maila tworzyć dopiero po jawnej kwalifikacji przez pracownika. Użyć tej samej logiki domenowej Lead → Opportunity co w gałęzi formularza WWW, ale nie automatyzować konwersji niejednoznacznej wiadomości.
5. Zwykłe wiadomości nie pojawiają się w widoku Leads ani w pipeline Opportunity. Pozostają w module Mail.
6. Zachować `sourceMailAccountId`, `sourceMailMessageId`, nadawcę i datę odbioru. CRM przechowuje tylko metadane źródłowe i krótkie podsumowanie; surowa wiadomość i załączniki pozostają w Mail.
7. Idempotencja po parze `sourceMailAccountId + sourceMailMessageId`: ponowna synchronizacja tego samego maila nie tworzy duplikatów Lead. Dodać unikalność na poziomie bazy lub użyć trwałego mechanizmu receipt.
8. W UI Mail / Inbox wyświetlić trzy jasne stany: „Zapytanie ofertowe”, „Zwykła wiadomość”, „Wymaga kwalifikacji”. Nie mieszać tych etykiet ze stage Opportunity.
9. Ręczne akcje „Utwórz leada” / „Zakwalifikuj jako zapytanie ofertowe” wymagają potwierdzenia, respektują uprawnienia i zapisują wynik decyzji. Nie tworzyć Leada dla zwykłej wiadomości bez jawnej decyzji.
10. Nie klasyfikować wyłącznie po pojedynczych słowach-kluczach. Reguła automatyczna ma korzystać z kontekstu nadawcy/wątku i dostępnych metadanych; niepewne przypadki zawsze trafiają do `needs_review`. Klasyfikacja wspomagana AI nie może otrzymywać danych osobowych ani treści sprawy, jeżeli obowiązujące ograniczenia prywatności tego zabraniają; preferować jawne reguły i decyzję pracownika.

## DoD — kryteria akceptacji

- [ ] Zwykły e-mail zostaje w Mail i nie tworzy Lead ani Opportunity.
- [ ] Jednoznaczne zapytanie o usługę prawną tworzy jeden Lead ze źródłem `email` i linkiem do wiadomości.
- [ ] Niejednoznaczny e-mail trafia do „Wymaga kwalifikacji” i nie tworzy Opportunity automatycznie.
- [ ] Opportunity dla e-maila powstaje dopiero po jawnej kwalifikacji.
- [ ] Zgłoszenie z publicznego formularza WWW nadal tworzy Opportunity zgodnie z DoD gałęzi formularza; zwykły e-mail nie jest traktowany jak formularz.
- [ ] Odpowiedź w istniejącym wątku nie tworzy kolejnego Leada.
- [ ] Ponowne przetworzenie tej samej wiadomości nie duplikuje Lead/Opportunity.\n- [ ] Utworzenie Lead i konwersja do Opportunity korzystają ze wspólnego serwisu domenowego z PR #61.\n- [ ] Opportunity powstaje przez Lifecycle; żadna ścieżka nie zapisuje `stage` bezpośrednio.
- [ ] Surowa treść i załączniki pozostają w Mail; CRM nie otrzymuje ich kopii.
- [ ] UI rozdziela „Zapytanie ofertowe”, „Zwykła wiadomość” i „Wymaga kwalifikacji”.
- [ ] Ręczna kwalifikacja i odrzucenie działają zgodnie z uprawnieniami i zapisują wynik decyzji.
- [ ] Realtime Mail i Inbox nie tworzą podwójnych powiadomień ani rekordów.
- [ ] Testy obejmują ofertowy, zwykły, niejednoznaczny e-mail, odpowiedź w wątku, duplikat webhooka i brak uprawnień.
- [ ] Playwright E2E potwierdza rozdzielenie Mail, Leads i Opportunities.
- [ ] TypeScript, lint, testy CRM i build przechodzą bez wyłączania ani osłabiania testów.

## Integracja z Lifecycle — NocoBase 3

Nie dodawać klasycznego `@nocobase/plugin-workflow-webhook` i nie uruchamiać Mail przez nową publiczną trasę webhook. Karta pluginu `@nocobase/plugin-workflow-webhook` wymienia obsługę 1.x/2.x, nie 3.x. Sam wizualny plugin `@nocobase/plugin-workflow` i kodowy `@nocobase/lifecycle` to odrębne mechanizmy; w tym repo jawne listy pluginów nie rejestrują Workflow pluginów, natomiast `LifecycleRuntime` jest już zarejestrowany w CRM.

Mail jest wewnętrznym źródłem danych i ma być obsłużony przez istniejący mechanizm NocoBase Mail. Nie dokładać listenera/webhooka, który dubluje już zsynchronizowane wiadomości.

Serwis domenowy z branchu bazowego `feat/crm-intake-lifecycle-bridge` ma być jedynym miejscem tworzenia Leada i konwersji do Opportunity:
- wiadomość ofertowa po klasyfikacji tworzy Lead przez serwis z `intakeSource=email` i referencją do maila;
- Opportunity nie powstaje automatycznie przy samym odbiorze e-maila; pracownik kwalifikuje Lead i dopiero wtedy uruchamia tę samą domenową konwersję do Opportunity;
- odpowiedź w istniejącym wątku, newsletter, faktura i zwykła korespondencja nie tworzą Lead ani Opportunity;
- niejednoznaczny przypadek czeka na decyzję człowieka;
- jeżeli Opportunity jest tworzona/zmieniana, korzystać z `LifecycleRuntime`; nie zapisywać `stage` bezpośrednio.

Nie przekazywać surowej treści ani załączników do CRM/AI. CRM zapisuje krótkie podsumowanie i źródłowe identyfikatory wiadomości; oryginalna wiadomość pozostaje w Mail.

## Miejsca integracji do zweryfikowania przed kodowaniem

- `client/inbox/crm-lead.tsx` — renderer i kolejka decyzji Lead.
- `server/routes/crm.ts` — pola źródłowe, konwersja i idempotencja.
- integracja NocoBase Mail i producent zdarzenia `crm.mail-lead-captured` — ustalić faktyczne miejsce przechwytywania przed modyfikacją.
- `server/crm-resources.ts` — uprawnienia pól i akcji.
- testy Mail, CRM i Playwright.

## Zależność i kolejność PR\n\nTen branch jest niezależnym potomkiem `feat/crm-intake-lifecycle-bridge` (PR #61), tak samo jak publiczny formularz (PR #59). Nie zależy od implementacji strony WWW ani PR #59; oba kanały korzystają ze wspólnego serwisu domenowego. Po scaleniu PR #61 oba PR-y potomne można przestawić na `main`.

## Poza zakresem

Budowa nowego klienta poczty, automatyczne zamienianie każdej wiadomości na Lead, kopiowanie całych wiadomości do CRM, automatyczne wysyłanie odpowiedzi, tworzenie sprawy prawnej (Legal Matter).
