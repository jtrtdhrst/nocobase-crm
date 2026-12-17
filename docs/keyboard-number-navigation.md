# Skróty numeryczne do nawigacji CRM (wzorzec Pipedrive)

## Cel

Dodać do NocoBase CRM obsługę skrótów klawiaturowych pozwalających przechodzić bezpośrednio do głównych sekcji aplikacji przez naciśnięcie cyfry. Zachowanie ma być wzorowane na głównej nawigacji Pipedrive: klawisze `1–8` otwierają przypisane pozycje, a `9` otwiera menu „More” z pozostałymi sekcjami.

Użytkownik ma widzieć przypisane cyfry w menu (lub w podpowiedzi po najechaniu, gdy sidebar jest zwinięty). Nawigacja klawiaturą i kliknięcie pozycji menu muszą prowadzić do dokładnie tej samej strony.

**Przykładowe zachowanie obowiązkowe:** naciśnięcie `1` otwiera Home, a naciśnięcie `2` otwiera Inbox.

## Potwierdzony stan projektu

To aplikacja **NocoBase 3**, obecnie oparta w `package.json` na `@nocobase/app-client 4.0.0-beta.19` i `@nocobase/app-server 5.0.0-beta.18`. Nie używać dokumentacji ani API NocoBase 2.

Ważne pliki aplikacji:

- `client/routes.ts` — deklaracje tras CRM i ich kolejność.
- `client/layouts/app-layout.tsx` — główny shell; otrzymuje drzewo menu z tras widocznych dla użytkownika i rozróżnia menu biznesowe od menu ustawień.
- `client/layouts/components/navigation-menu.tsx` — renderuje menu, sekcje, grupy, pozycje i ich stany aktywne.
- `client/layouts/components/app-sidebar.tsx` — sidebar desktop/mobile i istniejący mechanizm obsługi skrótu Ctrl/Cmd+B.
- `client/routing/route-navigation.ts` — budowanie drzewa nawigacji z tras i filtrowanie według uprawnień.
- `client/routing/navigation-destination.ts` — wspólny mechanizm rozwiązywania celów nawigacji.
- `client/lib/navigation-transform.ts` — aplikacyjna transformacja drzewa menu.
- `tests/client/navigation-menu.test.tsx` i `tests/client/app-layout-routes.test.tsx` — istniejące testy menu i layoutu.
- `.agents/rules/shell.md` — obowiązujące reguły utrzymania shella, sidebaru i nawigacji.

Nie dodawać nowego pluginu tylko po to, aby nasłuchiwać klawiszy. To funkcja istniejącej aplikacyjnej nawigacji klienta.

## Mapa skrótów

Numery poniżej są przypisane do aktualnych głównych pozycji CRM. Nazwa „Clients” jest nagłówkiem grupy, a nie osobną stroną — nie zużywa numeru.

| Klawisz | Pozycja menu                         | Trasa / identyfikator             |
| ------- | ------------------------------------ | --------------------------------- |
| `1`     | Home                                 | `home`                            |
| `2`     | Inbox (widok „Do obsłużenia” leadów) | `crmInbox`                        |
| `3`     | Leads                                | `crmLeads`                        |
| `4`     | Companies                            | `crmCompanies`                    |
| `5`     | Contacts                             | `crmContacts`                     |
| `6`     | Legal matters                        | `crmMatters`                      |
| `7`     | Opportunities                        | `crmOpportunities`                |
| `8`     | Tasks                                | `crmTasks`                        |
| `9`     | More                                 | Otwiera listę pozostałych pozycji |

Po połączeniu Inbox i Leads w jedną przestrzeń Inbox nie ma osobnej pozycji w menu: `/crm/inbox` przekierowuje do `/crm/leads?queue=inbox`. Klawisz `2` nadal otwiera ten widok, a `3` pozostaje przy Leads; cyfra `2` nie jest wyświetlana przy żadnej pozycji menu, bo żadna pozycja jej nie odpowiada.

Pozycja `9 – More` ma zawierać wszystkie pozostałe widoczne pozycje menu, w ich dotychczasowej kolejności. W obecnym menu są to:

1. Legal deadlines (`crmLegalDeadlines`)
2. Mail (trasa dostarczana przez zarejestrowany plugin Mail)
3. Knowledge (trasa dostarczana przez zarejestrowany plugin Knowledge)

Dla tras pluginów należy korzystać z rzeczywistych tras przekazanych do runtime i istniejących danych menu. Nie zakładać na sztywno nazw wewnętrznych ani ścieżek URL tych tras.

Jeżeli użytkownik nie ma uprawnień do danej pozycji, pozycja nie może się pojawić w menu ani być osiągalna skrótem. Brak uprawnień nie może powodować ujawnienia nazwy niedostępnej strony. Numery podstawowych pozycji pozostają stabilne — ukrycie jednej pozycji nie przesuwa numerów pozostałych.

W przyszłości nowe pozycje menu, które nie mają jawnie przypisanego numeru głównego, trafiają do „More”. Nie zmieniać mapowania `1–8` bez świadomej zmiany tej specyfikacji.

## Zachowanie użytkowe

### Nawigacja

- `1–8` natychmiast przechodzą do wskazanej strony CRM.
- `9` otwiera / zamyka menu „More”; nie otwiera Legal deadlines bezpośrednio.
- Menu „More” musi być w pełni obsługiwane klawiaturą: po otwarciu przenieść fokus do menu lub pierwszej pozycji; umożliwić wybór strzałkami, Tab oraz Enter/Space; `Esc` zamyka menu i przywraca fokus do przycisku „More”.
- Wybór pozycji „More” wykonuje zwykłą nawigację aplikacji, bez pełnego przeładowania strony.
- Kliknięcia myszą, linki, zaznaczenie aktualnej strony, historia przeglądarki, basename wdrożenia i istniejące zachowanie tras pozostają bez zmian.
- Skróty dotyczą głównego menu CRM. Gdy shell pokazuje menu System settings lub Personal settings, skróty CRM są nieaktywne.

### Widoczność numerów

- W rozwiniętym sidebarze każda z pozycji `1–8` ma mały, dyskretny znacznik klawisza po prawej stronie etykiety.
- Przycisk „More” pokazuje `9`.
- W zwiniętym sidebarze cyfra jest widoczna w podpowiedzi tooltip po najechaniu/fokusie, razem z nazwą pozycji; nie może zasłaniać ikony.
- Na urządzeniach mobilnych, gdzie menu jest rozwijane jako sheet, numery są widoczne przy etykietach w ten sam sposób co w rozwiniętym sidebarze.
- Podpowiedzi i oznaczenia muszą być dostępne dla czytników ekranu. Użyć odpowiednich nazw dostępności i `aria-keyshortcuts`, bez zastępowania nimi widocznej etykiety.
- Dodać krótką, zlokalizowaną informację o skrótach, np. „Skróty: 1–8 · 9 More”, w miejscu, które nie konkuruje wizualnie z nawigacją.

## Wymagania implementacyjne

1. Obsługę klawiszy podłączyć na poziomie zalogowanego shella aplikacji, a nie do pojedynczej strony CRM. Zmiana trasy nie może usuwać listenera ani rejestrować kolejnych listenerów.
2. Jako źródła menu użyć istniejącego, przefiltrowanego drzewa tras przekazanego do `AppLayout`. Nie tworzyć drugiej, niezależnej listy stron ani nie omijać `useRouteNavigation`.
3. Dla podstawowych pozycji mapować istniejące identyfikatory tras. Dla „More” wykorzystać pozostałe pozycje nawigacyjne z aktualnego drzewa menu.
4. Nie hardkodować adresów URL. Nawigować przez React Router i istniejący mechanizm rozwiązywania celu trasy, tak aby działały basename wdrożenia, trasy pluginów oraz standardowa historia przeglądarki.
5. Zachować strukturę menu. Grupa „Clients” pozostaje nagłówkiem sekcji; Companies i Contacts są osobnymi pozycjami z klawiszami `4` i `5`.
6. Obsłużyć zarówno cyfry z górnego rzędu klawiatury, jak i klawiatury numerycznej.
7. Skróty są aktywowane tylko dla pojedynczej cyfry bez Ctrl, Cmd/Meta, Alt i Shift. Ignorować `event.repeat`, `event.defaultPrevented` oraz zdarzenia w trakcie IME/composition.
8. Nie przechwytywać cyfr podczas wpisywania tekstu. Listener musi ignorować fokus w `input`, `textarea`, `select`, elementach `contenteditable`, edytorach rich-text/code, polach wyszukiwania i innych kontrolkach edycyjnych. Nie wolno psuć formularzy, filtrów tabel, wyszukiwania, dialogów ani edytora dokumentów.
9. Nie przechwytywać skrótów przeglądarki ani systemu operacyjnego. Nie obsługiwać kombinacji z modyfikatorami.
10. Nie uruchamiać skrótu, gdy użytkownik jest niezalogowany, gdy menu nawigacyjne jest zastąpione przez menu ustawień ani gdy nie ma gotowego, autoryzowanego drzewa tras.
11. Nie zmieniać API, tras serwerowych, bazy danych, uprawnień ani logiki biznesowej. To rozszerzenie nawigacji po stronie klienta.
12. Wszystkie nowe teksty interfejsu przeprowadzić przez istniejący mechanizm i zasoby i18n. Nie dodawać tekstów widocznych użytkownikowi na sztywno.

## Zachowanie bezpieczeństwa i dostępności

- Skróty muszą korzystać wyłącznie z tras, które istnieją w drzewie menu użytkownika po filtracji uprawnień.
- Nie wykonywać nawigacji do adresu uzyskanego przez zgadywanie lub z nieautoryzowanego route ID.
- Nie zabierać fokusu z pola formularza ani edytora.
- Klawisz `9` nie może otwierać menu „More”, gdy fokus znajduje się w polu tekstowym, edytorze, polu wyszukiwania lub kontrolce formularza.
- Widoczne znaczniki cyfr nie mogą być jedynym sposobem zrozumienia skrótów; nazwa pozycji nadal musi być dostępna.
- Skróty nie mogą zmieniać ani usuwać danych, uruchamiać akcji biznesowych lub zatwierdzać formularzy.

## Testy wymagane przed zakończeniem

### Testy jednostkowe

- Poprawna mapa `1–8` dla identyfikatorów tras CRM.
- „Clients” jako nagłówek nie zajmuje numeru, a Companies i Contacts są liczone osobno.
- `9` otwiera „More”, a lista overflow zachowuje kolejność Legal deadlines, Mail, Knowledge.
- Nowe pozycje menu bez jawnego skrótu trafiają do „More”.
- Brakujące lub niedozwolone trasy nie są możliwe do uruchomienia skrótem.
- Cyfry z górnego rzędu i numpada działają tak samo.
- Zdarzenia z modyfikatorem, powtarzane, IME/composition i `defaultPrevented` są ignorowane.
- Zdarzenia z pól tekstowych, selectów, edytorów, wyszukiwania i dialogów nie wywołują nawigacji.

### Testy komponentów / integracyjne

- W menu rozwiniętym wyświetlają się właściwe znaczniki `1–8` i `9`.
- W menu zwiniętym numer jest obecny w tooltipie, a ikona pozostaje czytelna.
- Po kliknięciu cyfry przechodzi się do właściwej strony bez przeładowania dokumentu.
- Po `9` można wybrać Legal deadlines, Mail i Knowledge wyłącznie klawiaturą.
- Po przejściu między trasami listener działa tylko raz.
- Po przejściu do ustawień skróty CRM są wyłączone; po powrocie do CRM działają ponownie.
- Test użytkownika z ograniczonymi uprawnieniami potwierdza, że ukryta pozycja nie jest widoczna ani osiągalna przez skrót.

### Kontrola regresji

Sprawdzić również, że:

- normalne wpisywanie cyfr w formularzach, tabelach, wyszukiwarce i edytorze działa bez zmian;
- menu działa na desktopie, w zwiniętym sidebarze i w mobilnym sheet;
- zwykłe kliknięcia i nawigacja przeglądarki nadal działają;
- istniejący Ctrl/Cmd+B nadal nie przełącza sidebara;
- nie zmieniono tras ani kolejności menu poza wydzieleniem pozycji overflow do „More”.

## Kryteria akceptacji

Zmiana jest gotowa, gdy wszystkie poniższe warunki są spełnione:

- [ ] `1` otwiera Home.
- [ ] `2` otwiera Inbox.
- [ ] `3` otwiera Leads.
- [ ] `4` otwiera Companies.
- [ ] `5` otwiera Contacts.
- [ ] `6` otwiera Legal matters.
- [ ] `7` otwiera Opportunities.
- [ ] `8` otwiera Tasks.
- [ ] `9` otwiera menu „More” zawierające Legal deadlines, Mail i Knowledge.
- [ ] Numery są widoczne przy pozycjach menu lub w tooltipach.
- [ ] Nie występuje przechwytywanie cyfr podczas wpisywania tekstu.
- [ ] Uprawnienia i istniejący routing pozostają nadrzędne wobec skrótów.
- [ ] Testy jednostkowe i komponentowe skrótów przechodzą.
- [ ] Przeprowadzono formatowanie, lint i właściwe testy dla zmienionych plików.

## Poza zakresem

- Skróty literowe do tworzenia rekordów (np. nowy lead, task, company).
- Przypisywanie własnych numerów przez użytkownika.
- Zmiana kolejności menu w preferencjach.
- Nowy plugin NocoBase, migracja bazy danych lub zmiana API serwerowego.
- Modyfikowanie globalnych komponentów frameworka NocoBase.

## Dokumentacja źródłowa

### NocoBase 3

- [Pages, routes and menus](https://docs.nocobase.com/core/extension-development/pages-and-menus/) — deklaracje tras, elementy menu, kolejność i grupy.
- [Plugin declarations and public exports](https://docs.nocobase.com/core/extension-development/plugin-declarations/) — sposób rozszerzania aplikacji przez publiczne mechanizmy v3.
- [Write your first plugin](https://docs.nocobase.com/core/extension-development/write-your-first-plugin/) — rejestracja i weryfikacja rozszerzeń w aplikacji v3; nowy plugin nie jest potrzebny dla tej funkcji.

### Pipedrive

- [Interfejs Pipedrive — skróty i nawigacja](https://support.pipedrive.com/pl/article/quick-actions-in-pipedrive) — klawisze `1–8` dla głównych pozycji, `9` dla „More”, widoczność numeru po najechaniu na pozycję i możliwość wyłączenia skrótów w preferencjach interfejsu.

### Repozytorium aplikacji

- `client/routes.ts`
- `client/layouts/app-layout.tsx`
- `client/layouts/components/navigation-menu.tsx`
- `client/layouts/components/app-sidebar.tsx`
- `client/routing/route-navigation.ts`
- `client/routing/navigation-destination.ts`
- `client/lib/navigation-transform.ts`
- `.agents/rules/shell.md`
- `tests/client/navigation-menu.test.tsx`
- `tests/client/app-layout-routes.test.tsx`
