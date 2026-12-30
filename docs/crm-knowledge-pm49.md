# CRM Knowledge tab update — tasks and Kanban

This file is the documentation update for the CRM Knowledge tab (`/crm/knowledge`). The PRD source is `docs/crm-prd.md`; if the preview cannot be used to update the existing Knowledge entries, add the content below to the existing system documentation entry and update its Tasks section from the PRD source.

## System documentation entry — update the existing “Zadania” section

### Zadania

Strona `/crm/tasks` łączy aktywności sprzedażowe i pracę realizacyjną w widoku listy lub kanbana. Oba widoki mają filtry statusu i typu aktywności oraz licznik wyników; stan widoku i filtrów pozostaje w adresie strony.

- Lista i kanban nie pokazują wpisów czasu ani mierzonego czasu pracy. Ewidencja czasu pozostaje osobną funkcją.
- Status jest zawsze opisany tekstem. Na kanbanie status można zmienić selektorem obsługiwanym klawiaturą i dotykiem; przeciąganie kart jest opcjonalnym skrótem.
- Lista pokazuje temat, typ aktywności, status, termin, firmę i projekt. Kanban pokazuje te same informacje na kartach; na telefonie karty układają się pionowo.
- Termin po czasie jest wyróżniony kolorem w tabeli i na kanbanie. Karta telefonu pokazuje również tekst „Overdue”.
- Formularze tworzenia i edycji używają wspólnych pól CRM i DatePicker. Nowe zadanie może być połączone z firmą, szansą i projektem; zadanie realizacyjne zapisuje `projectId`.
- Jeżeli zapis zadania się nie powiedzie, komunikat pozostaje widoczny wewnątrz otwartego formularza. Po zamknięciu formularza komunikat błędu jest czyszczony.
- Teksty strony, wspólnej tabeli i DatePicker są dostępne po angielsku, chińsku i polsku. Polski kalendarz używa polskich nazw miesięcy i dni tygodnia, a licznik zadań odmienia rzeczownik zależnie od liczby.

## PRD — update the existing Tasks requirements

- Lista i kanban nie pokazują wpisów czasu ani mierzonego czasu; status jest czytelny tekstem.
- Formularze korzystają ze wspólnych pól CRM i DatePicker, a zadanie realizacyjne może zapisać powiązanie z projektem.
- Zmiana statusu działa z klawiaturą i dotykiem bez konieczności przeciągania karty.
- Widoczne teksty strony zadań, wspólnej tabeli i kalendarza są kompletne w `en-US`, `zh-CN` i `pl-PL`, w tym poprawna polska odmiana licznika.
- Błąd zapisu tworzenia lub edycji pozostaje widoczny w otwartym formularzu i znika po zamknięciu.
- Przeterminowane terminy są wyróżnione kolorem w tabeli i na kanbanie; tekstowa etykieta „Overdue” pojawia się na karcie telefonu.
