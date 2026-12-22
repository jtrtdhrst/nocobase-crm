import enUS from './en-US.js';

const plPL = {
  ...enUS,
  navigation: {
    ...enUS.navigation,
    crmCompanies: 'Firmy',
    crmContacts: 'Kontakty',
    more: 'Więcej',
    shortcutsHint: 'Skróty: 1–8 · 9 Więcej',
    shortcutsHintMain: 'Skróty: 1–8',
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
  listFeedback: {
    ...enUS.listFeedback,
    loading: 'Ładowanie',
    noResults: 'Brak wyników',
    forbidden: 'Brak dostępu',
    unauthenticated: 'Sesja wygasła',
    failed: 'Nie udało się wczytać listy',
    refreshFailed: 'Odświeżanie nie powiodło się; pokazujemy poprzednie dane',
    retry: 'Spróbuj ponownie',
    retrying: 'Ponawianie…',
    clear: 'Wyczyść filtry',
    signIn: 'Zaloguj się',
    failedDescription: 'Sprawdź połączenie i spróbuj ponownie.',
    forbiddenDescription: 'Twoja rola nie ma dostępu do tej listy.',
    unauthenticatedDescription: 'Zaloguj się ponownie, aby kontynuować.',
  },
  actions: {
    ...enUS.actions,
    close: 'Zamknij',
  },
  pendingFeedback: {
    ...enUS.pendingFeedback,
    working: 'Pracuję…',
    longWait: 'To trwa dłużej niż zwykle. Możesz poczekać.',
  },
  'status.loading': 'Ładowanie',
  crm: {
    ...enUS.crm,
    actions: 'Akcje',
    cancel: 'Anuluj',
    create: 'Utwórz',
    edit: 'Edytuj',
    failed: 'Nie udało się wykonać żądania. Spróbuj ponownie.',
    actionFailedTitle: 'Nie udało się wykonać operacji',
    forbidden: 'Nie masz uprawnień do wykonania tej operacji.',
    required: 'To pole jest wymagane.',
    save: 'Zapisz',
    view: 'Podgląd',
    companies: {
      ...enUS.crm.companies,
      title: 'Firmy',
      new: 'Dodaj firmę',
      name: 'Nazwa firmy',
      industry: 'Branża',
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
    customers: {
      ...enUS.crm.customers,
      title: 'Klient 360',
      untitled: 'Klient',
    },
    projects: {
      ...enUS.crm.projects,
      title: 'Projekty',
      projectTitle: 'Projekt',
    },
  },
};

export default plPL;
