# CRM Knowledge tab update — legal deadlines

This file is the documentation to add to the CRM Knowledge tab (`/crm/knowledge`) in the deployed CRM application. The runner could not write to that tab (no authorized session or API key for the deployed CRM app was offered to this run), so the entry is delivered as a file here. Add it to the existing system documentation entry and append the PRD delta below to the PRD file.

## System documentation entry (add)

### Terminy prawne

- Rejestr terminów (`/crm/legal-deadlines`) ma trzy widoki: **Lista**, **Kalendarz** i **Zagrożone**. Wyszukiwarka i filtry (sprawa, osoba odpowiedzialna, typ, status realizacji) działają w każdym widoku; filtr sprawia, że pusty wynik czyta się jako „brak wyników”, a nie „brak danych”.
- Poziom ryzyka i każda przyczyna ryzyka mają zawsze tekst oraz ikonę; kolor tylko wzmacnia znaczenie. Poziomy: **Bez ryzyka**, **Uwaga**, **Ostrzeżenie**, **Krytyczny**. Przyczyny: **Po terminie**, **Zbliża się**, **Niezrealizowany**, **Niezweryfikowany**, **Brak osoby odpowiedzialnej**.
- Kalendarz pokazuje terminy miesiąca i dnia wybranej daty. Miesiąc zmienia się przyciskami poprzedni/następny albo klawiaturą; dni bez terminu też są fokusowalne, a wybrany dzień otwiera listę swoich terminów. Na szerokości 390 px kalendarz mieści się w ekranie bez przewijania w poziomie i obsługuje dotyk.
- Statusy: weryfikacja (**Niezweryfikowany**, **Zweryfikowany**) i realizacja (**Do realizacji**, **W toku**, **Zrealizowany**, **Pominięty**, **Anulowany**) zmieniają się z listy, z panelu szczegółów i z karty w widoku Zagrożone.
- Termin krytyczny wymaga potwierdzenia przez drugą osobę, inną niż osoba odpowiedzialna, zanim można go oznaczyć jako zweryfikowany. Osoba odpowiedzialna nie może potwierdzić własnego terminu ani zweryfikować go bez takiego potwierdzenia; przyciski wyjaśniają odmowę zamiast milczeć. Potwierdzenie zapisuje wynik (**Potwierdzony** / **Odrzucony**), notatkę, osobę i czas.
- Panel szczegółów pokazuje wszystkie dane terminu, ryzyko, szybką zmianę statusu i weryfikacji, potwierdzenie drugiej osoby oraz historię statusów (pole, wartość poprzednia → nowa, osoba, czas). Historia ma własny stan wczytywania, pustki i błędu z ponowieniem.
- Stany odczytu są wspólne dla widoków: wczytywanie, błąd z przyciskiem ponowienia (zachowujący wcześniej wczytane wiersze), brak danych i brak wyników. Błąd zapisu jest pokazany przy akcji, która go spowodowała.
- Wszystkie teksty są dostępne w en-US, zh-CN i pl-PL.

## PRD delta (append to the PRD file in the Knowledge tab)

- Rejestr terminów prawnych z widokami Lista, Kalendarz i Zagrożone, wspólnymi filtrami i wyszukiwaniem.
- Ryzyko jest czytelne bez koloru: poziom i przyczyna zawsze mają tekst oraz ikonę.
- Kalendarz jest użyteczny na 390 px, obsługuje klawiaturę i dotyk.
- Krytyczny termin: druga osoba potwierdza przed weryfikacją; odpowiedzialny nie potwierdza własnego terminu; historia zmian jest widoczna.
- Stany wczytywania, błędu (z ponowieniem), braku danych i braku wyników są spójne we wszystkich widokach.
- Pełne tłumaczenia en-US, zh-CN i pl-PL.
