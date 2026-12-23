import { renderWithApp } from '@nocobase/app-testing/client';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import packageMetadata from '../../package.json' with { type: 'json' };
import enUS from '../../client/locales/en-US.js';
import HomePage from '../../client/pages/home/index.js';

function renderHome() {
  return renderWithApp(<HomePage />, {
    namespace: packageMetadata.name,
    namespaces: { [packageMetadata.name]: enUS },
  });
}

/** The route part of a link, without the application's base path. */
function routePath(link: HTMLElement): string {
  const href = link.getAttribute('href') ?? '';
  const start = href.indexOf('/crm/');
  return start === -1 ? href : href.slice(start);
}

describe('home page', () => {
  it('headlines the CRM workspace and offers the new lead action', async () => {
    await renderHome();

    expect(
      screen.getByRole('heading', { level: 1, name: enUS.home.title }),
    ).toBeInTheDocument();
    // The action is Button render={<Link />}, which the design system renders with the button role.
    expect(
      routePath(
        screen.getByRole('button', { name: enUS.home.actions.newLead }),
      ),
    ).toBe('/crm/leads/new');
  });

  it('walks the pipeline from lead to opportunity to project', async () => {
    await renderHome();
    const pipeline = screen.getByRole('region', {
      name: enUS.home.pipeline.title,
    });

    expect(
      within(pipeline)
        .getAllByRole('link')
        .map((link) => routePath(link)),
    ).toEqual(['/crm/leads', '/crm/opportunities', '/crm/projects']);
  });

  it('lists every CRM module with its real route', async () => {
    await renderHome();
    const modules = screen.getByRole('region', {
      name: enUS.home.modules.title,
    });

    expect(
      within(modules)
        .getAllByRole('link')
        .map((link) => routePath(link)),
    ).toEqual([
      '/crm/leads',
      '/crm/companies',
      '/crm/contacts',
      '/crm/opportunities',
      '/crm/projects',
      '/crm/tasks',
      '/crm/matters',
      '/crm/legal-deadlines',
    ]);
  });
});
