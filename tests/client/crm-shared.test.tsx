import { useState } from 'react';
import { renderWithApp } from '@nocobase/app-testing/client';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  CrmDetailDialog,
  CrmFormDialog,
  CrmRowActionButtons,
  CrmSelectField,
  CrmTextAreaField,
  CrmTextField,
} from '../../client/pages/crm/shared.js';
import enUS from '../../client/locales/en-US.js';
import zhCN from '../../client/locales/zh-CN.js';

const namespace = '@nocobase/crm-shared-test';
const namespaces = {
  [namespace]: {
    'en-US': async () => ({ default: enUS }),
    'zh-CN': async () => ({ default: zhCN }),
  },
};
const options = { namespace, namespaces };

const companyOptions = [{ value: 'acme', label: 'Acme' }];

describe('CRM shared form fields', () => {
  it('marks an empty required field, shows its message and focuses it first', async () => {
    const onSubmit = vi.fn();
    await renderWithApp(
      <CrmFormDialog
        open
        onOpenChange={() => undefined}
        title='New contact'
        onSubmit={onSubmit}
      >
        <CrmTextField
          label='First name'
          name='first-name'
          required
          value=''
          onChange={() => undefined}
        />
        <CrmTextField
          label='Last name'
          name='last-name'
          required
          value='Doe'
          onChange={() => undefined}
        />
      </CrmFormDialog>,
      options,
    );
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: enUS.crm.create }));

    const first = screen.getByRole('textbox', { name: 'First name' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-invalid', 'true');
    expect(first).toHaveAttribute('aria-required', 'true');
    expect(first).toHaveAttribute('aria-describedby', 'first-name-error');
    expect(screen.getByText(enUS.crm.required)).toBeVisible();
    expect(
      screen.getByRole('textbox', { name: 'Last name' }),
    ).not.toHaveAttribute('aria-invalid');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('wires the select and the textarea to their hint and validation message', async () => {
    const onSubmit = vi.fn();
    await renderWithApp(
      <CrmFormDialog
        open
        onOpenChange={() => undefined}
        title='New matter'
        onSubmit={onSubmit}
      >
        <CrmSelectField
          label='Company'
          name='company'
          required
          value=''
          onChange={() => undefined}
          options={companyOptions}
        />
        <CrmTextAreaField
          label='Notes'
          name='notes'
          required
          hint='Optional context'
          value=''
          onChange={() => undefined}
        />
      </CrmFormDialog>,
      options,
    );
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: enUS.crm.create }));

    const company = screen.getByRole('combobox', { name: 'Company' });
    expect(company).toHaveFocus();
    expect(company).toHaveAttribute('aria-invalid', 'true');
    expect(company).toHaveAttribute('aria-describedby', 'company-error');
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    expect(notes).toHaveAttribute('aria-invalid', 'true');
    expect(notes).toHaveAttribute('aria-describedby', 'notes-hint notes-error');
    expect(screen.getAllByText(enUS.crm.required)).toHaveLength(2);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps a request error in the dialog while a field is edited', async () => {
    function Harness() {
      const [name, setName] = useState('Ada');
      const [requestError, setRequestError] = useState<string | null>(null);
      return (
        <CrmFormDialog
          open
          onOpenChange={() => undefined}
          title='Edit contact'
          error={requestError}
          onSubmit={() => setRequestError('The server rejected this contact.')}
        >
          <CrmTextField
            label='Name'
            name='contact-name'
            value={name}
            onChange={setName}
          />
        </CrmFormDialog>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<Harness />, options);

    await user.click(screen.getByRole('button', { name: enUS.crm.create }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-slot', 'crm-form-error');
    expect(alert).toHaveFocus();
    expect(within(alert).getByText(enUS.crm.requestFailedTitle)).toBeVisible();
    expect(
      within(alert).getByText('The server rejected this contact.'),
    ).toBeVisible();
    // A request error is not a field error: the field stays valid.
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-invalid');

    await user.type(screen.getByLabelText('Name'), ' Lovelace');
    expect(screen.getByText('The server rejected this contact.')).toBeVisible();
  });

  it('keeps a failed submit visible when the host passes no error', async () => {
    function Harness() {
      const [name, setName] = useState('Ada');
      const [calls, setCalls] = useState(0);
      return (
        <CrmFormDialog
          open
          onOpenChange={() => undefined}
          title='Edit contact'
          onSubmit={() => {
            setCalls((count) => count + 1);
            return calls === 0
              ? Promise.reject(new Error('Server rejected it.'))
              : Promise.resolve();
          }}
        >
          <CrmTextField
            label='Name'
            name='failed-contact-name'
            value={name}
            onChange={setName}
          />
        </CrmFormDialog>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<Harness />, options);

    await user.click(screen.getByRole('button', { name: enUS.crm.create }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-slot', 'crm-form-error');
    expect(within(alert).getByText(enUS.crm.failed)).toBeVisible();
    expect(alert).toHaveFocus();

    // Editing the field must not hide the request error.
    await user.type(screen.getByLabelText('Name'), ' Lovelace');
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByText(enUS.crm.failed)).toBeVisible();

    // A new attempt starts clean: the retried request succeeds and the old
    // error is gone.
    await user.click(screen.getByRole('button', { name: enUS.crm.create }));
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    );
  });

  it('shows a field error under its field with the invalid state', async () => {
    await renderWithApp(
      <CrmTextField
        label='Email'
        name='contact-email'
        value='ada@'
        onChange={() => undefined}
        error='Enter a complete email address.'
      />,
      options,
    );
    const field = screen.getByLabelText('Email');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', 'contact-email-error');
    expect(screen.getByText('Enter a complete email address.')).toBeVisible();
  });

  it('submits once while the request is pending', async () => {
    let finish!: () => void;
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await renderWithApp(
      <CrmFormDialog
        open
        onOpenChange={() => undefined}
        title='New task'
        onSubmit={onSubmit}
      >
        <CrmTextField
          label='Title'
          name='task-title'
          value='Follow up'
          onChange={() => undefined}
        />
      </CrmFormDialog>,
      options,
    );
    const user = userEvent.setup();
    const submit = screen.getByRole('button', { name: enUS.crm.create });
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(submit).toBeDisabled();
    expect(submit).toHaveAttribute('aria-busy', 'true');
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await waitFor(() => expect(submit).toBeEnabled());
  });

  it('closes on Escape and returns focus to the control that opened it', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open editor</button>
          <CrmFormDialog
            open={open}
            onOpenChange={setOpen}
            title='Editor'
            onSubmit={() => undefined}
          >
            <CrmTextField
              label='Note'
              name='editor-note'
              value=''
              onChange={() => undefined}
            />
          </CrmFormDialog>
        </>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<Harness />, options);
    const trigger = screen.getByRole('button', { name: 'Open editor' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Editor' });
    expect(dialog).toBeVisible();

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  });

  it('keeps Tab and Shift+Tab inside the open dialog', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <CrmFormDialog
          open={open}
          onOpenChange={setOpen}
          title='Editor'
          onSubmit={() => undefined}
        >
          <CrmTextField
            label='First'
            name='trap-first'
            value=''
            onChange={() => undefined}
          />
          <CrmTextField
            label='Second'
            name='trap-second'
            value=''
            onChange={() => undefined}
          />
        </CrmFormDialog>
      );
    }
    const user = userEvent.setup();
    await renderWithApp(<Harness />, options);
    const dialog = screen.getByRole('dialog', { name: 'Editor' });
    // The dialog's focus guards redirect on the next frame, so every step
    // waits for the redirect instead of asserting while the guard has focus.
    const tabStaysInside = async (shift: boolean): Promise<void> => {
      await user.tab({ shift });
      await waitFor(() =>
        expect(dialog.contains(document.activeElement)).toBe(true),
      );
    };
    for (let index = 0; index < 8; index += 1) await tabStaysInside(false);
    for (let index = 0; index < 8; index += 1) await tabStaysInside(true);
  });
});

describe('CRM shared overlays and row actions', () => {
  it('shows a detail dialog with its fields and closes through Escape', async () => {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    await renderWithApp(
      <CrmDetailDialog
        open
        onOpenChange={onOpenChange}
        title='Contact'
        description='Details of the contact'
        fields={[
          { label: 'Email', value: 'ada@example.com' },
          { label: 'Phone', value: '' },
        ]}
      />,
      options,
    );
    const dialog = screen.getByRole('dialog', { name: 'Contact' });
    expect(within(dialog).getByText('Details of the contact')).toBeVisible();
    expect(within(dialog).getByText('ada@example.com')).toBeVisible();
    expect(within(dialog).getByText('—')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(onOpenChange.mock.calls[0]?.[0]).toBe(false);
  });

  it('names the row action group and lets the keyboard press both actions', async () => {
    const onView = vi.fn();
    const onEdit = vi.fn();
    const user = userEvent.setup();
    await renderWithApp(
      <CrmRowActionButtons onView={onView} onEdit={onEdit} />,
      options,
    );
    expect(screen.getByRole('group', { name: enUS.crm.actions })).toBeVisible();
    const view = screen.getByRole('button', { name: enUS.crm.view });
    view.focus();
    await user.keyboard('{Enter}');
    expect(onView).toHaveBeenCalledOnce();
    await user.keyboard('{Tab}{Enter}');
    expect(onEdit).toHaveBeenCalledOnce();
  });
});
