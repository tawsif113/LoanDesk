# How a decision moves through LoanDesk

[Project overview](../README.md) · [API walkthrough](api.md) · [BPMN definition](../backend/src/main/resources/processes/loan-origination.bpmn20.xml)

This page covers the built-in origination process under **Applications**. The [Studio architecture](studio.md#what-happens-on-deployment) covers runtime deployment, three embedded engines, version selection and parallel case tasks in **Operations**.

The workbench gives a loan officer, a document analyst, a credit reviewer and a branch manager a shared case record. The essential constraint is that one case can have only one active human task. An earlier screen may display a valid decision long after someone else has completed that task.

## Public demo

[LoanDesk on Vercel](https://loandesk-tawsif113.vercel.app/) separates each visitor’s sample cases from the persistent local API. The [Vercel configuration](../vercel.json) serves a Vite build and routes only API requests to the Java container. The [showcase profile](../backend/src/main/resources/application-showcase.properties) disables the shared CRUD endpoints and startup seeds. The browser starts from a snapshot of the 12 fictional cases.

1. The [React adapter](../frontend/src/showcase.ts) stores the queue in session storage. Each tab can reload, run through decisions and reset without editing another visitor’s queue.
2. The browser sends numeric loan terms and an ordered list of actor/action pairs to [ShowcaseApi](../backend/src/main/java/com/tawsif/loandesk/ShowcaseApi.java). It omits applicant names, purposes and notes.
3. The endpoint calls the same loan service and Flowable process used by the full app. It returns the stage and temporary engine IDs, then Spring rolls back the transaction. The container uses an isolated PostgreSQL instance available only on loopback.
4. Each command replays the selected application in a new transaction. A different container can serve the next step. Requests are limited to 24 steps to bound replay cost.

This public mode illustrates routing. Because the sender controls the path, it cannot establish identity or provide a trustworthy audit log. Run the Compose version to explore persistent task identities, transaction isolation, retry handling and row locks. The remainder of this document describes that version.

## Component boundaries

```mermaid
flowchart TD
    UI[React workbench] -->|JSON via Nginx or Vite| Web[Spring MVC]
    Web --> Service[LoanService]
    Service -->|Start process or complete task| Engine[Embedded Flowable engine]
    Service -->|JDBC| Cases[(Cases and business events)]
    Engine --> EngineDB[(Flowable runtime and history)]
    subgraph PostgreSQL
      Cases
      EngineDB
    end
```

| Component | Responsibility |
| --- | --- |
| [React workspace](../frontend/src/main.tsx) | Fetch one application list, filter locally by stage or owner, and open a case |
| [Case dialog](../frontend/src/CaseDialog.tsx) | Send a stable request UUID, require a note, and render the returned state after each command |
| [API](../backend/src/main/java/com/tawsif/loandesk/ApplicationApi.java) | Bind typed requests, validate ranges and format application errors |
| [Loan service](../backend/src/main/java/com/tawsif/loandesk/LoanService.java) | Enforce the command contract, lock cases, call Flowable and write the business history |
| [Process definition](../backend/src/main/resources/processes/loan-origination.bpmn20.xml) | Assign tasks and evaluate exclusive gateways using the amount and the most recent decision |
| [Database schema](../backend/src/main/resources/schema.sql) | Enforce unique request, process and task IDs, constrain case stages and order the timeline |

## One application, several tasks

1. A submission inserts an application using `request_id` as a unique idempotency key. PostgreSQL generates the numeric primary key. The service starts `loanOrigination` with a business key like `LD-1012` and an integer process variable named `amount`.
2. Flowable runs synchronously until it reaches the first user task, `verify`. The engine persists its state. A reviewer can open the application later, even after a server restart. No Java request thread needs to wait for that reviewer.
3. After each completion, the service asks Flowable for the next active task. Its definition key becomes the current stage. If no task exists, the service checks that the process ended and maps the final approval or decline to the terminal stage.
4. The service updates the queue projection and appends a business event in the same transaction. The API returns the case and events so the UI does not have to predict the next stage.

### BPMN contract

| Task key | Assigned demo role | Command | Next step |
| --- | --- | --- | --- |
| `verify` | `analyst` | `RETURN` | `correct` |
| `correct` | `officer` | `RESUBMIT` | A new `verify` task |
| `verify` | `analyst` | `VERIFY` | `review` |
| `review` | `checker` | `DECLINE` | `declined` |
| `review` | `checker` | `APPROVE` | `approved` up to BDT 500,000, otherwise `authorize` |
| `authorize` | `manager` | `APPROVE` or `DECLINE` | `approved` or `declined` |

The [frontend model](../frontend/src/model.ts) mirrors the available buttons and role names. The API checks the live task assignee and allowed command. The BPMN conditions determine the branch. An analyst can repeat the correction loop without changing the original amount or term. The officer records the correction in a note. Changing loan terms would need explicit amendment rules.

## Two reviewers, one decision

```mermaid
sequenceDiagram
    participant A as Tab A
    participant B as Tab B
    participant S as LoanService
    participant P as PostgreSQL
    participant F as Flowable
    A->>S: Approve case 1012, task T1
    S->>P: Lock application 1012
    B->>S: Decline case 1012, task T1
    S->>P: Wait for the same row
    S->>F: Complete T1 and read new task T2
    S->>P: Store T2, append event, commit
    S-->>A: 200 with senior approval pending
    P-->>S: Lock acquired, current task is T2
    S-->>B: 409, refresh the case
```

A stage check alone is insufficient. A file can move from verification to corrections and back to verification. The original task ID is stale even though the stage is identical. The lock and ID check together enforce one successful completion from an old screen. A unique constraint on `loan_event.completed_task` supplies another safeguard.

### What is atomic?

Spring manages the embedded engine and JDBC work through a shared data source. The case record, Flowable changes and business event commit together. The rollback integration test advances a task inside an outer transaction, marks it for rollback and checks that the original task is active, the application is unchanged and the event count did not grow.

Submissions have a different retry rule. A concurrent insert with the same UUID waits on the unique index. If the original transaction commits, the retry loads the existing case, compares its normalized fields and returns the **current** detail. Changed input gets HTTP 409. Sequence gaps are possible and harmless.

## Storage and inspection

| Store | Contents |
| --- | --- |
| `loan_application` | Request ID, applicant, purpose, amount in whole taka, term in months, creation time, process ID, current task ID and stage |
| `loan_event` | Actor role, action, note, completed task ID, resulting stage and timestamp. The API only appends rows |
| Flowable runtime | Process execution, task assignments and variables while an instance is active |
| Flowable history | Process and activity history, including the terminal activity after completion |

A single ordered SQL query serves the dashboard. Case detail uses a repeatable-read snapshot for the loan and timeline. Events sort by their database ID, so equal timestamps do not reorder a fast sequence of seeded actions. The timeline is an application-level history. A database administrator could still modify records.

Inspect a case in the local Compose database.

```sh
docker compose exec db psql -U loandesk -d loandesk
```

```sql
SELECT id, stage, process_id, task_id
FROM loan_application ORDER BY id DESC;

SELECT actor, action, note, next_stage, occurred_at
FROM loan_event WHERE loan_id = 1012 ORDER BY id;
```

## Operating assumptions and changes

- **Single engine and one active task.** Parallel tasks, timers and message waits would require a different projection. Direct engine mutations bypass the business log. Route all commands through the service.
- **Built-in model evolution.** Spring Boot deploys the BPMN file on startup. An existing instance remains associated with its deployed definition. When adding a task, update the allowed actions, schema constraints, UI mapping, sample paths and tests together. Plan an explicit migration for in-flight cases. Changing the threshold also requires updated UI hints and boundary tests.
- **Local scale.** The demo uses one backend, an empty-database seed check, startup schema creation and an unpaginated queue. A larger deployment needs coordinated migrations, server-side pagination, a deployment strategy for model versions and operational monitoring.
- **Security and privacy.** The demo role is a caller-supplied header. Before any real use, replace it with authenticated identities, check permissions for every read and write, enforce separation of duties by identity, and design access controls and retention for sensitive data. Keep credentials out of source control and use least-privilege database users. The included fictional policy is for demonstrating routing only.
