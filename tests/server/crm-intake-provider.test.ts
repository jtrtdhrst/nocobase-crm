// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { jobExecutorServiceToken } from '@nocobase/app-server/jobs';
import { loggingToken } from '@nocobase/app-server/logging';
import { databaseManagerToken } from '@nocobase/db';
import { ServiceContainer } from '@nocobase/service-provider';
import type { Application } from '@nocobase/app-server/application';

import CrmProvider from '../../server/providers/crm.js';

test('starts without Lifecycle tables: it warns and leaves effects idle', async () => {
  const container = new ServiceContainer();
  const executor = {
    registerJob: vi.fn(),
    setup: vi.fn(async () => undefined),
    addJob: vi.fn(async () => ({
      jobId: 'job-1',
      jobName: 'nocobase-crm/intake-outbox',
      enqueuedAt: new Date(),
    })),
  };
  const warn = vi.fn();
  container.instance(databaseManagerToken, {
    collections: () => ({ get: async () => undefined }),
  } as never);
  container.instance(jobExecutorServiceToken, {
    getJobExecutor: () => executor,
  } as never);
  container.instance(loggingToken, {
    getLogger: () => ({ warn, error: vi.fn() }),
  } as never);
  const app = {
    container,
    appName: 'provider-test',
    config: {
      get: () => ({ outboxMaxAttempts: 3 }),
    },
  } as unknown as Application;

  const provider = new CrmProvider(app);
  provider.register();
  await provider.start();

  expect(executor.registerJob).toHaveBeenCalledOnce();
  expect(executor.setup).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledWith(
    'Lifecycle effects are idle because their collections are not installed.',
  );
  await provider.shutdown();
});
