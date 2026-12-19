# Planner — ClickUp Planner parity

Status: implementation specification for `feat/planner-clickup-style`.
Target application: NocoBase CRM 3.0.0-beta.1.

## 1. Goal

Add a first-class **Planner** navigation entry that behaves like ClickUp Planner: a persistent task backlog beside a time-grid calendar. Users can create tasks, schedule them by dragging them onto the grid, move scheduled blocks, resize them, inspect tasks, and create tasks or calendar events directly from a time slot.

This is functional and interaction parity, not a pixel-for-pixel copy or use of ClickUp branding/assets. Follow the application's design system and existing NocoBase shell.

The supplied screenshot is the visual baseline:
- compact left sidebar with task filters and sections;
- week columns with an all-day row and a vertical time scale;
- task/event blocks placed on the grid;
- current-time indicator;
- date navigation and timescale controls.

## 2. Existing application contracts — preserve them

The CRM already has a canonical `crmTasks` collection and `/crm/tasks` page:
- task fields include `subject`, `description`, `dueAt`, `status`, `statusChangedAt`, `ownerId`, `companyId`, `opportunityId`, and `contactId`;
- `ownerId` is set to the creating user and participates in the existing task access model. Do not silently reinterpret it as the person assigned to do the work;
- `dueAt` is a deadline, not a scheduled start or a calendar block;
- `crmTaskTimeEntries` stores recorded work intervals. Scheduling must not create time entries or start a timer.

Use `crmTasks` as the one source of truth for task identity, title, description, status and CRM relationships. Do not add a second generic tasks collection or duplicate task records for calendar display.

The new Planner is a new work-planning surface, not a replacement for existing task CRUD, Kanban or time-entry screens. Preserve existing task links from Leads, Opportunities and Customer 360.

## 3. Data model

### 3.1 Extend tasks only with task-level properties

Add migration fields to `crmTasks` only where they describe the task itself:
- `priority`: a defined, validated priority level (for example urgent/high/normal/low);
- `timeEstimateMinutes`: nullable positive integer estimate;
- `assigneeId`: nullable user reference for the person expected to do the task.

Keep `ownerId` as the existing owner/creator and retain all current access semantics. Confirm whether the product wants a single assignee or multiple assignees before implementing multi-assignee UI; do not model an array of names in a text column.

Update the API schemas, read/write field allowlists, composite resource grants, task form, task detail and locales together. Validate positive estimates and valid user IDs server-side. Check visibility of related CRM records on create/update, as existing routes do.

### 3.2 Add scheduled blocks as a separate entity

Create `crmTaskScheduleBlocks` (or an equally explicit name) to represent a planned interval. A task may have more than one block; one task can therefore be split across multiple focus sessions.

Minimum fields:
- `id`;
- `taskId` (foreign key to `crmTasks`);
- `userId` (the calendar/Planner owner for this scheduled block);
- `startAt` and `endAt` as timezone-aware instants stored in UTC;
- `timezone` as the IANA timezone used when the interval was created/displayed;
- `createdAt`, `updatedAt`, and an optimistic-concurrency `version`.

Enforce `endAt > startAt`, valid task ownership/access, and a minimum supported duration. Index task, user and interval lookup fields. Do not prevent overlapping blocks at database level: overlapping schedules may be intentional, but display a clear conflict warning where applicable.

A block is not a task deadline and is not a time-entry. Moving/resizing a block must not mutate `crmTasks.dueAt`, `crmTaskTimeEntries`, task status, or owner unless the user separately edits those fields.

### 3.3 Deletion and lifecycle

Deleting a schedule block removes only that scheduling interval; it never deletes the underlying CRM task. Completing or archiving a task must not leave misleading active blocks. Define and test the policy for completed/cancelled tasks (hide, mark inactive, or remove future blocks); preserve history where required.

## 4. Planner interface

Route: `/planner`, with a first-class `Planner` navigation entry. Use the existing authenticated route conventions, application page frame, theme tokens, NocoBase UI Library and shadcn primitives. Register every UI string in `client/locales/en-US.ts`, `pl-PL.ts`, and `zh-CN.ts`.

### 4.1 Left sidebar

Provide collapsible, usable sections corresponding to the Planner model:
- **Priorities** — tasks grouped by priority;
- **Meetings with** — colleague/calendar filter, subject to calendar permissions;
- **Assigned to me** — tasks assigned to the signed-in user;
- **Today & overdue** — tasks due today or overdue and not completed;
- **Backlog** — unscheduled tasks, with search and practical filters.

The section headers must expand/collapse, with counts where meaningful. Task rows must show enough information to identify and prioritize work without opening every record. Clicking a task opens a preview/details surface. Support keyboard focus and accessible drag alternatives (for example, an action to schedule at a chosen time); drag-and-drop cannot be the only way to operate the Planner.

Backlog means tasks without an active schedule block in the visible planning scope. A scheduled block is a reference to its task, not a second task. Do not hide a task from all other relevant filters merely because it has a block.

### 4.2 Time grid and navigation

Initial default view: **Week**, with Monday-first weeks in the Polish locale. Provide Day, 4 days and Week timescales; include Month only if its UX is a real date-oriented overview rather than a misleading hourly grid.

The calendar surface must include:
- all-day lane;
- day headers and date labels;
- vertical time scale with configurable visible hours and scroll;
- clear current-time line;
- previous/next navigation and Today;
- date-range label/date picker;
- timezone indicator and explicit timezone selection;
- show/hide weekends;
- show/hide sidebar;
- responsive layout that remains usable on a narrow viewport.

Use browser/user settings as the default timezone, with Europe/Warsaw as the application fallback. Correctly handle daylight-saving transitions; a local wall-clock time must not shift unexpectedly when the user changes timezone.

### 4.3 Task scheduling interactions

- Drag an unscheduled task from Backlog onto a grid slot to create a schedule block.
- Default block duration comes from `timeEstimateMinutes`; if absent, use a configurable sensible default and make the duration visible/editable before or after placement.
- Drag an existing block to another date/time to move it.
- Resize using the top/bottom edge or equivalent handles to change start/end. Use a documented snap interval (default 15 minutes); provide a sensible minimum duration.
- The UI can optimistically move/resize, but must roll back and explain a failed save or version conflict.
- Clicking a block opens its task/event preview; an explicit action opens the canonical task detail.
- Allow a task to have multiple schedule blocks without duplicating the task.
- Add a keyboard-accessible “Schedule” action as an alternative to drag.

Persist every create/move/resize. A page refresh must restore the exact interval. Do not implement drag state as front-end-only decoration.

### 4.4 Creating from the calendar

Clicking an empty time slot opens a create flow with the slot's start and a default duration prefilled. The user can choose:
- create a CRM task (new task + schedule block in one coherent operation);
- create a calendar event (through the Google Calendar integration supplied by the other branch).

The task flow must capture at least title, assignee, priority, estimate, optional deadline, and relevant CRM links. The event flow must not create a CRM task unless the user explicitly chooses to link/create one.

The plus action in Planner should offer the same task/event choices without needing a calendar click. Creating a task must not require leaving Planner.

### 4.5 Task preview and editing

Provide a compact preview that can display/edit permitted task properties, status, assignee, priority, estimate, deadline and CRM relationships. Use existing CRM authorization and task APIs; no direct client writes around server rules.

## 5. Permissions and API

Extend the existing `crm.tasks` composite-resource model and add explicit grants for schedule-block operations. Every backend route must:
- require authentication;
- apply explicit authorization and record-scope checks;
- verify the caller can see the task and related CRM records;
- validate times, durations, timezone names and versions;
- prevent cross-user reads/writes to another user's private schedule;
- return the application's standard `{ data }` response and standard API errors;
- use idempotent submission protection for create operations and concurrency checks for move/resize.

A client-side hidden control is not a security boundary. Do not expose schedule-block CRUD through an unrestricted generic repository if that bypasses these checks.

## 6. End-to-end acceptance criteria

Add unit/server/database tests and Playwright coverage. The feature is not complete until these behaviors are proven:

1. Backlog task can be dragged onto a time slot; a persisted schedule block appears with the estimate-derived duration.
2. Block can be dragged to a different day/time; after reload it remains at the new interval.
3. Block can be resized longer and shorter; both boundaries persist after reload.
4. Clicking an empty slot creates a task and block with the selected start/duration.
5. The plus action creates a task without requiring a slot.
6. One task can have two independent blocks; editing one does not overwrite the other.
7. Removing a block does not delete the task or its time entries.
8. Scheduling does not change `dueAt`, task status or recorded time.
9. A stale version/save conflict rolls back the optimistic UI and gives a useful message.
10. Unauthorized users cannot read or manipulate another user's blocks or tasks.
11. Existing CRM task, lead, opportunity and time-tracking tests remain green.
12. The page works by keyboard and on mobile without horizontal overflow or inaccessible drag-only actions.

## 7. Implementation order

1. Read the current UI baseline and NocoBase 3 page/plugin skills from this repository before writing frontend code.
2. Add migration + rollback tests for task fields and schedule-block collection.
3. Add server routes, schemas, record-scope checks, permissions and service tests.
4. Add route, locales and Planner UI.
5. Add Playwright tests for the acceptance criteria.
6. Run targeted database/server/client checks and the required whole-app UI lint before delivery.

## 8. ClickUp reference material

Use these official guides for interaction behavior, not as permission to copy branding or implementation:
- [What is the Planner?](https://help.clickup.com/hc/en-us/articles/29051586233879-What-is-the-Planner)
- [Schedule tasks from your Planner](https://help.clickup.com/hc/en-us/articles/35975611704087-Schedule-tasks-from-your-Planner)
- [Create events and schedule meetings from your Planner](https://help.clickup.com/hc/en-us/articles/35975552416023-Create-events-and-schedule-meetings-from-your-Planner)
- [Customize your Planner](https://help.clickup.com/hc/en-us/articles/35975729722519-Customize-your-Planner)
