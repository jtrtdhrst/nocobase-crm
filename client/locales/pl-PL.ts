import enUS from './en-US.js';

const plPL = {
  ...enUS,
  'auth.welcome': 'Witaj ponownie',
  'auth.loginDescription':
    'Zaloguj się nazwą użytkownika lub adresem e-mail i hasłem.',
  'auth.registerTitle': 'Utwórz konto',
  'auth.registerDescription': 'Utwórz konto, aby rozpocząć pracę.',
  'auth.registrationAccepted': 'Zgłoszenie rejestracji wysłane',
  'auth.registrationGuidance':
    'Spróbuj zalogować się podaną nazwą użytkownika i hasłem. Jeśli ten adres e-mail ma już konto, nowe dane nie zastąpią dotychczasowych. Zaloguj się na istniejące konto lub odzyskaj hasło. Przed logowaniem wykonaj instrukcje weryfikacji, jeśli aplikacja je udostępni.',
  'auth.forgotTitle': 'Nie pamiętasz hasła?',
  'auth.forgotDescription':
    'Podaj adres e-mail. Jeśli konto istnieje, wyślemy link do zmiany hasła.',
  'auth.passwordResetUnavailable':
    'Samodzielne odzyskiwanie hasła jest wyłączone. Poproś administratora o zmianę hasła.',
  'auth.capabilityLoadFailed':
    'Nie udało się sprawdzić dostępności odzyskiwania hasła.',
  'auth.retry': 'Spróbuj ponownie',
  'auth.loading': 'Wczytywanie',
  'auth.resetDescription': 'Wybierz nowe hasło do swojego konta.',
  'auth.resetTitle': 'Zmień hasło',
  'auth.identifier': 'Nazwa użytkownika lub e-mail',
  'auth.password': 'Hasło',
  'auth.signIn': 'Zaloguj się',
  'auth.signingIn': 'Logowanie…',
  'auth.hidePassword': 'Ukryj hasło',
  'auth.showPassword': 'Pokaż hasło',
  'auth.forgotLink': 'Nie pamiętasz hasła?',
  'auth.noAccount': 'Nie masz konta?',
  'auth.signUp': 'Zarejestruj się',
  'auth.createAccount': 'Utwórz konto',
  'auth.creatingAccount': 'Tworzenie konta…',
  'auth.name': 'Imię i nazwisko',
  'auth.username': 'Nazwa użytkownika',
  'auth.email': 'E-mail',
  'auth.confirmPassword': 'Potwierdź hasło',
  'auth.existingAccount': 'Masz już konto?',
  'auth.passwordMismatch': 'Hasła nie są jednakowe.',
  'auth.resetting': 'Zmiana hasła…',
  'auth.newPassword': 'Nowe hasło',
  'auth.confirmNewPassword': 'Potwierdź nowe hasło',
  'auth.invalidResetLink':
    'Ten link do zmiany hasła jest nieprawidłowy lub wygasł.',
  'auth.backToSignIn': 'Wróć do logowania',
  'auth.sendResetLink': 'Wyślij link do zmiany hasła',
  'auth.sending': 'Wysyłanie…',
  'auth.resetSent':
    'Jeśli konto istnieje, link do zmiany hasła został wysłany.',
  'auth.rememberPassword': 'Pamiętasz hasło?',
  'auth.methods': 'Metody logowania',
  'auth.or': 'Lub kontynuuj przez',
  'auth.continueWith': 'Kontynuuj przez {provider}',
  'auth.about': 'O aplikacji',
  'auth.platform': 'Platforma aplikacji wspierana przez AI',
  'auth.marketingTitleFirst': 'AI + NocoBase',
  'auth.marketingTitleSecond': 'Twórz niezawodne systemy biznesowe',
  'auth.marketingDescription':
    'AI pozwala elastycznie kształtować interfejs, a NocoBase zapewnia dane, uprawnienia i nadzór.',
  'auth.frontend': 'Interfejs wspierany przez AI',
  'auth.frontendDescription': 'Elastyczne narzędzia do tworzenia interfejsów.',
  'auth.foundation': 'Fundament NocoBase',
  'auth.foundationDescription': 'Niezawodne dane, kontrola dostępu i nadzór.',
  'auth.marketingFooter': 'Swoboda tworzenia. Pewność działania.',
  'auth.passwordResetSuccess':
    'Hasło zostało zmienione. Zaloguj się nowym hasłem.',
  'auth.requestNewResetLink': 'Poproś o nowy link',
  'auth.invalidCredentials':
    'Nieprawidłowa nazwa użytkownika, e-mail lub hasło. Sprawdź dane i spróbuj ponownie.',
  'auth.resumeDescription':
    'Zaloguj się, aby kontynuować. Jeśli sesja wygasła, ponownie podaj dane konta.',
  'auth.sessionExpired':
    'Sesja wygasła. Zaloguj się ponownie, aby kontynuować.',
  'auth.accountDisabled':
    'To konto jest wyłączone. Skontaktuj się z administratorem.',
  'auth.rateLimited': 'Zbyt wiele prób. Poczekaj chwilę i spróbuj ponownie.',
  'auth.networkError':
    'Nie udało się połączyć. Sprawdź połączenie i spróbuj ponownie.',
  'auth.passwordRequirements':
    'Hasło nie spełnia skonfigurowanych wymagań długości. Wybierz inne hasło.',
  'auth.loginFailed':
    'Nie udało się zalogować. Sprawdź dane i spróbuj ponownie lub skontaktuj się z administratorem.',
  'auth.registrationFailed':
    'Nie udało się zarejestrować konta. Sprawdź nazwę użytkownika, e-mail i hasło lub zaloguj się na istniejące konto.',
  'auth.resetRequestFailed':
    'Nie udało się zamówić linku do zmiany hasła. Spróbuj ponownie lub skontaktuj się z administratorem.',
  'auth.resetFailed':
    'Nie udało się zmienić hasła. Poproś o nowy link lub skontaktuj się z administratorem.',
  'deviceApproval.title': 'Zatwierdź urządzenie',
  'deviceApproval.description':
    'Wiersz poleceń lub inne urządzenie prosi o zalogowanie na Twoje konto. Zatwierdź tylko logowanie rozpoczęte przez Ciebie.',
  'deviceApproval.enterCode': 'Wpisz kod widoczny na swoim urządzeniu.',
  'deviceApproval.codeLabel': 'Kod',
  'deviceApproval.continue': 'Kontynuuj',
  'deviceApproval.checking': 'Sprawdzanie kodu…',
  'deviceApproval.confirm':
    'Sprawdź, czy kod zgadza się z kodem na Twoim urządzeniu.',
  'deviceApproval.client': 'Żądanie od: {{client}}',
  'deviceApproval.approve': 'Zatwierdź',
  'deviceApproval.approving': 'Zatwierdzanie…',
  'deviceApproval.deny': 'Odrzuć',
  'deviceApproval.denying': 'Odrzucanie…',
  'deviceApproval.approved':
    'Urządzenie zatwierdzone. Wróć do terminala, aby kontynuować. Możesz zamknąć tę stronę.',
  'deviceApproval.denied':
    'Żądanie odrzucone. Urządzenie nie zostało zalogowane. Możesz zamknąć tę stronę.',
  'deviceApproval.expired':
    'Kod wygasł. Ponownie rozpocznij logowanie na urządzeniu.',
  'deviceApproval.invalid':
    'Kod jest nieprawidłowy. Porównaj go z kodem na urządzeniu i spróbuj ponownie.',
  'deviceApproval.notYours': 'Ten kod jest już zatwierdzany przez inne konto.',
  'deviceApproval.error': 'Nie udało się obsłużyć żądania. Spróbuj ponownie.',
  'deviceApproval.retry': 'Spróbuj ponownie',
  'deviceApproval.otherCode': 'Wpisz inny kod',
  formFeedback: {
    ...enUS.formFeedback,
    required: 'Wypełnij to pole.',
    invalidValue: 'Sprawdź tę wartość.',
    field: 'Ta wartość została odrzucona. Sprawdź ją i spróbuj ponownie.',
    invalid: 'Sprawdź wyróżnione pola i spróbuj ponownie.',
    failed:
      'Nie udało się wysłać formularza. Wpisane dane zostały zachowane. Spróbuj ponownie.',
    network:
      'Nie udało się połączyć. Sprawdź połączenie i spróbuj ponownie. Wpisane dane zostały zachowane.',
    denied:
      'Nie masz uprawnień do wysłania formularza. Wpisane dane zostały zachowane.',
  },
  'status.loading': 'Wczytywanie',
  navigation: {
    ...enUS.navigation,
    crmCompanies: 'Firmy',
  },
  home: {
    ...enUS.home,
    title: 'Przestrzeń CRM',
    description:
      'Leady, klienci, szanse, projekty i sprawy prawne w jednym miejscu.',
    actions: {
      newLead: 'Nowy lead',
    },
    pipeline: {
      ...enUS.home.pipeline,
      title: 'Od leadu do projektu',
      description:
        'Każdy klient zaczyna się jako lead. Kwalifikowany lead staje się szansą, a wygrana szansa otwiera projekt realizacji.',
      step: 'Krok {{number}}',
      lead: {
        title: 'Lead',
        description:
          'Zgłoszenie przychodzi e-mailem, telefonem lub formularzem i trafia do rejestru ze źródłem oraz oczekiwanym przez klienta rezultatem.',
        action: 'Otwórz leady',
      },
      opportunity: {
        title: 'Szansa',
        description:
          'Kwalifikowany lead jest konwertowany, a szansa przechodzi przez etapy sprzedaży aż do wygranej lub przegranej.',
        action: 'Otwórz szanse',
      },
      project: {
        title: 'Projekt',
        description:
          'Wygrana szansa otwiera projekt realizacji z własnymi zadaniami dla zespołu.',
        action: 'Otwórz projekty',
      },
    },
    modules: {
      ...enUS.home.modules,
      title: 'Moduły',
      description: 'Wszystkie obszary CRM, każdy na własnej stronie.',
      leads: {
        title: 'Leady',
        description: 'Rejestruj zgłoszenia i decyduj, które warto prowadzić.',
      },
      companies: {
        title: 'Firmy',
        description:
          'Organizacje, z którymi pracujesz, wraz z danymi rejestrowymi.',
      },
      contacts: {
        title: 'Kontakty',
        description: 'Osoby w firmach klientów i klienci indywidualni.',
      },
      opportunities: {
        title: 'Szanse',
        description:
          'Transakcje w procesie sprzedaży, od kwalifikacji do wygranej.',
      },
      projects: {
        title: 'Projekty',
        description: 'Praca realizacyjna otwierana z wygranej szansy.',
      },
      tasks: {
        title: 'Zadania',
        description:
          'Telefony, spotkania i follow-upy powiązane z klientami i szansami.',
      },
      matters: {
        title: 'Sprawy prawne',
        description:
          'Praca prawna dla klienta, powiązana z jego leadem lub szansą.',
      },
      legalDeadlines: {
        title: 'Terminy prawne',
        description: 'Terminy sądowe i ustawowe wraz z ich stanem ryzyka.',
      },
    },
  },
  crm: {
    ...enUS.crm,
    companies: {
      ...enUS.crm.companies,
      title: 'Firmy',
      new: 'Dodaj firmę',
      name: 'Nazwa firmy',
      industry: 'Branża',
      email: 'E-mail firmowy',
      phone: 'Telefon firmowy',
      website: 'Strona internetowa',
      address: 'Adres',
      nip: 'NIP',
      regon: 'REGON',
      krs: 'KRS',
      legalForm: 'Forma prawna',
      legalName: 'Nazwa prawna',
      tradingName: 'Nazwa handlowa',
      businessStatus: 'Status działalności',
      businessStartDate: 'Data rozpoczęcia działalności',
      businessEndDate: 'Data zakończenia działalności',
      primaryPkdCode: 'Główny kod PKD',
      pkdCodes: 'Pozostałe kody PKD',
      activityAddresses: 'Adresy wykonywania działalności',
      listHint: 'Jedna pozycja w wierszu.',
      vatStatus: 'Status VAT',
      workingAddress: 'Adres prowadzenia działalności',
      residenceAddress: 'Adres siedziby',
      vatLookupStatus: 'Status weryfikacji VAT',
      vatLookupDate: 'Data weryfikacji VAT',
      vatLookupCompletedAt: 'Data zakończenia weryfikacji',
      vatRequestId: 'Identyfikator zapytania',
      refreshVat: 'Odśwież dane VAT',
      vatInvalidNip: 'Nieprawidłowy NIP',
      vatDuplicateNip: 'Firma z tym NIP-em lub KRS-em już istnieje',
      vatNotFound: 'Nie znaleziono danych rejestrowych dla tego NIP-u',
      vatFetching: 'Pobieranie danych firmy…',
      vatEnriched: 'Dane firmy zostały uzupełnione',
      vatFailed: 'Nie udało się pobrać danych VAT',
    },
  },
};

export default plPL;
