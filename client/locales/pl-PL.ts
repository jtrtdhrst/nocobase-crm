import enUS from './en-US.js';

const plPL = {
  ...enUS,
  navigation: {
    ...enUS.navigation,
    crmCompanies: 'Firmy',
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
      vatStatus: 'Status VAT',
      workingAddress: 'Adres prowadzenia działalności',
      residenceAddress: 'Adres siedziby',
      vatLookupStatus: 'Status weryfikacji VAT',
      vatLookupDate: 'Data weryfikacji VAT',
      vatLookupCompletedAt: 'Data zakończenia weryfikacji',
      vatRequestId: 'Identyfikator zapytania',
      refreshVat: 'Odśwież dane VAT',
      vatInvalidNip: 'Nieprawidłowy NIP',
      vatFetching: 'Pobieranie danych firmy…',
      vatEnriched: 'Dane firmy zostały uzupełnione',
      vatFailed: 'Nie udało się pobrać danych VAT',
    },
  },
};

export default plPL;
