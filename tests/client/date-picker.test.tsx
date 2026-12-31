import { renderWithApp } from '@nocobase/app-testing/client';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { DatePicker } from '../../client/components/date-picker.js';
import enUS from '../../client/locales/en-US.js';
import plPL from '../../client/locales/pl-PL.js';

const namespace = '@nocobase/date-picker-test';
const namespaces = {
  [namespace]: {
    'en-US': async () => ({ default: enUS }),
    'pl-PL': async () => ({ default: plPL }),
  },
};

describe('DatePicker', () => {
  it('uses the Polish interface labels and calendar locale', async () => {
    await renderWithApp(
      <DatePicker
        value={new Date(2026, 1, 1)}
        onChange={() => undefined}
        clearable
      />,
      { namespace, namespaces, locale: 'pl-PL' },
    );

    await userEvent.click(screen.getByRole('button', { name: /lutego 2026/i }));

    expect(await screen.findByText(/luty 2026/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Wyczyść' })).toBeVisible();
  });
});
