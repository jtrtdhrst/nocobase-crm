import { renderWithApp } from '@nocobase/app-testing/client';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CrmFormDialog, CrmTextField } from '../../client/pages/crm/shared.js';
import enUS from '../../client/locales/en-US.js';
import zhCN from '../../client/locales/zh-CN.js';

const namespace = '@nocobase/crm-form-test';
const namespaces = {
  [namespace]: {
    'en-US': async () => ({ default: enUS }),
    'zh-CN': async () => ({ default: zhCN }),
  },
};

describe.each([
  ['en-US', enUS],
  ['zh-CN', zhCN],
] as const)('%s', (locale, copy) => {
  it('blocks an empty required field with a localized inline error', async () => {
    const onSubmit = vi.fn();
    await renderWithApp(
      <CrmFormDialog
        open
        onOpenChange={vi.fn()}
        title={copy.crm.create}
        onSubmit={onSubmit}
      >
        <CrmTextField
          label={copy.crm.companies.name}
          name='name'
          required
          value=''
          onChange={vi.fn()}
        />
      </CrmFormDialog>,
      { locale, namespace, namespaces },
    );

    const input = screen.getByRole('textbox', {
      name: copy.crm.companies.name,
    });
    expect(input).not.toHaveAttribute('required');
    await userEvent.click(
      screen.getByRole('button', { name: copy.crm.create }),
    );

    expect(onSubmit).not.toHaveBeenCalled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(
      copy.crm.validation.required,
    );
    expect(input).toHaveFocus();
  });

  it('submits when the required field has a value', async () => {
    const onSubmit = vi.fn();
    await renderWithApp(
      <CrmFormDialog
        open
        onOpenChange={vi.fn()}
        title={copy.crm.create}
        onSubmit={onSubmit}
      >
        <CrmTextField
          label={copy.crm.companies.name}
          name='name'
          required
          value='Acme'
          onChange={vi.fn()}
        />
      </CrmFormDialog>,
      { locale, namespace, namespaces },
    );

    await userEvent.click(
      screen.getByRole('button', { name: copy.crm.create }),
    );

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
