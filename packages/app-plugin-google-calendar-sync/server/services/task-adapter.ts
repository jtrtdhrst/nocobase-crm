import { createHash } from 'node:crypto';

import type { DatabaseManager } from '@nocobase/db';

import type { CalendarMappingTargetAdapter } from '../tokens.js';
import { asDate } from './rows.js';

interface TaskRow {
  id: string;
  subject: string;
  description: string | null;
  dueAt: Date | string | null;
  ownerId: string;
}

const versionOf = (task: TaskRow | undefined): string => {
  if (!task) return 'missing';
  return createHash('sha256')
    .update(
      JSON.stringify([
        task.subject ?? null,
        task.description ?? null,
        asDate(task.dueAt)?.toISOString() ?? null,
      ]),
    )
    .digest('hex')
    .slice(0, 32);
};

/**
 * The CRM task side of the mapping contract. Only these three task fields are
 * owned by the event mapping: title, description and due time. Status and
 * every relation stay task-owned, so a Google change can never close a task.
 */
export class CrmTaskMappingAdapter implements CalendarMappingTargetAdapter {
  public readonly targetType = 'crmTask' as const;

  public constructor(private readonly database: DatabaseManager) {}

  private get tasks() {
    return this.database.repository<TaskRow>('crmTasks');
  }

  public async exists(targetId: string): Promise<boolean> {
    return Boolean(await this.tasks.findOne({ filter: { id: targetId } }));
  }

  public async ownedBy(targetId: string, userId: string): Promise<boolean> {
    const task = await this.tasks.findOne({ filter: { id: targetId } });
    return task?.ownerId === userId;
  }

  public async label(targetId: string): Promise<string | null> {
    const task = await this.tasks.findOne({ filter: { id: targetId } });
    return task?.subject ?? null;
  }

  public async toProviderEvent(targetId: string): Promise<{
    summary: string;
    description: string | null;
    startAt: Date;
    endAt: Date;
  } | null> {
    const task = await this.tasks.findOne({ filter: { id: targetId } });
    if (!task) return null;
    const start = asDate(task.dueAt) ?? new Date(Date.now() + 60 * 60_000);
    return {
      summary: task.subject,
      description: task.description,
      startAt: start,
      endAt: new Date(start.getTime() + 30 * 60_000),
    };
  }

  public async applyProviderEvent(
    targetId: string,
    event: {
      summary: string | null;
      description: string | null;
      startAt: Date | null;
      endAt: Date | null;
    },
  ): Promise<void> {
    const task = await this.tasks.findOne({ filter: { id: targetId } });
    if (!task) return;
    const values: Record<string, unknown> = {};
    if (event.summary !== null) values.subject = event.summary.slice(0, 255);
    if (event.description !== null) values.description = event.description;
    if (event.startAt) values.dueAt = event.startAt;
    if (Object.keys(values).length === 0) return;
    await this.tasks.updateOne({ filter: { id: targetId }, values });
  }

  public async version(targetId: string): Promise<string> {
    return versionOf(
      await this.tasks.findOne({ filter: { id: targetId } }),
    );
  }
}
