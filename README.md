# LoanDesk

**A loan origination workbench built with React, Spring Boot, embedded Flowable 8 and PostgreSQL.**

[**Open Workflow studio**](https://loandesk-tawsif113.vercel.app/#studio) · [Operations](https://loandesk-tawsif113.vercel.app/#operations) · [Studio guide and API](docs/studio.md)

Design a **BPMN** approval process, select reviewers with a **DMN** decision table or run an investigation with parallel **CMMN** tasks. Publish a new version while a loan is open, then compare it with a second loan for the same amount. Operations highlights the active tasks on each diagram.

## Two ways to explore LoanDesk

**Studio and Operations** let you create and run new models. Start with **New decision table → Deploy v1**, then **New workflow → Deploy v1 → Run latest**. The workflow uses the table to assign its credit assessment. The [step-by-step example](docs/studio.md#compare-two-policies) changes the approval limit from BDT 500,000 to BDT 700,000.

**Applications** uses a separate, prebuilt process with a correction loop. What changes when a borrower requests one extra taka? At BDT 500,000 a credit reviewer can approve a case. At BDT 500,001 the same action creates a second task for a branch manager. Open both cases, switch roles and watch the workflow take different routes.

[**Try LoanDesk on Vercel**](https://loandesk-tawsif113.vercel.app/) · [Portfolio walkthrough](https://tawsif-portfolio.flaro-tech.com/#loandesk) · [Architecture](docs/architecture.md) · [REST examples](docs/api.md) · [Executable BPMN](backend/src/main/resources/processes/loan-origination.bpmn20.xml) · [Tests](#tests)

![LoanDesk workbench showing a searchable queue, stages and demo role selector](docs/workbench.jpg)

## Live demo

[Open a private demo workspace](https://loandesk-tawsif113.vercel.app/) and select **Adnan Karim**. Add a note, approve the request and switch to the branch manager for a final decision. Click **Reset demo** to start over. The first action can take a few seconds while the Java service starts.

In Applications, the public demo keeps cases in the current browser tab through reloads. Each action sends just the amount, term and sequence of roles and commands to the Spring Boot service. Flowable evaluates that path in a temporary PostgreSQL transaction. Names, purposes and notes stay in the tab. In Studio the service also receives model definitions including names, task labels and rules. References, notes and task answers stay in the tab. Closing or resetting the tab clears public versions and runs. Use fictional data only.

For persistent cases, stable process IDs, concurrent reviewers and the full REST API, use the Docker Compose setup below. See [how the two modes work](docs/architecture.md#public-demo).

## Quick start

Install Docker with the Compose v2 plugin and run the following commands.

```sh
git clone https://github.com/tawsif113/LoanDesk.git
cd LoanDesk
export STUDIO_ADMIN_KEY="$(openssl rand -hex 32)"
docker compose up --build -d
docker compose ps
```

Keep the generated key in this shell. Enter it in **Administrator key** when publishing a local Studio version. You can inspect it privately with `printenv STUDIO_ADMIN_KEY`. Leaving the variable unset disables persistent publishing. The [Studio guide](docs/studio.md#local-persistence) covers shared storage, versioning and permissions.

Open **[LoanDesk on localhost](http://127.0.0.1:5173)** once the frontend starts. The first build downloads Maven and npm dependencies. A new database gets 12 fictional cases in different stages. They are created by calling the workflow service, so the histories and task IDs are real.

| Service | Local address | Role |
| --- | --- | --- |
| React 19, TypeScript, Vite | [127.0.0.1:5173](http://127.0.0.1:5173) | Nginx serves the UI and proxies requests under `/api` |
| Java 21, Spring Boot 4, Flowable 8 | [127.0.0.1:8080/api/applications](http://127.0.0.1:8080/api/applications) | Runs BPMN, DMN and CMMN, validates commands and returns history |
| PostgreSQL 17 | `127.0.0.1:5433` | Stores application data, engine tables and a separate test database |

**Demo use only.** Use fictitious information. The role picker simulates four users. Anyone with access to the API can supply the role header. Document checks and corrections are represented by notes. No document uploads, identity checks, credit scoring, payments or disbursements take place. The threshold is an illustrative rule.

## Try the workflow

The steps below describe the persistent Compose version. The public demo uses the same decision paths and generates fresh engine IDs on each run.

1. Open **Adnan Karim** in the seeded queue. An analyst returned this application for a missing statement. The timeline shows the officer’s response and the new verification.
2. As **Credit reviewer**, add a note and approve. The case stays open because it exceeds the limit. Expand **Flowable process details** and compare the current task ID with the process instance ID.
3. Switch to **Branch manager** in the case, add a reason and approve or decline. Find the completed application under **Decisions**. The process ID is unchanged and there is no active task.
4. Open **Rehan Kabir** at exactly BDT 500,000. Switch to **Credit reviewer** and approve. It goes straight to Decisions.
5. For the correction loop, choose **New application**. Switch to **Loan officer**, submit, then switch to **Document analyst** and return the file. Respond as the officer, resubmit and verify it as the analyst. **My tasks** always follows the selected role.

![Application detail with an active review task and a correction history](docs/review.jpg)

## Process model

```mermaid
flowchart TD
    S([Submitted]) --> V[Analyst checks documents]
    V --> D{Complete?}
    D -->|No| C[Officer supplies corrections]
    C -->|Resubmit| V
    D -->|Yes| R[Credit reviewer]
    R -->|Decline| X([Declined])
    R -->|Approve| A{Above BDT 500,000?}
    A -->|No| Y([Approved])
    A -->|Yes| M[Branch manager]
    M -->|Approve| Y
    M -->|Decline| X
```

The diagram summarizes the [BPMN 2.0 file](backend/src/main/resources/processes/loan-origination.bpmn20.xml). It includes layout coordinates for a BPMN modeler. Flowable executes the gateways and creates the user tasks. The UI displays the state that the API reads back from the engine.

## Engineering decisions

- **Retry a submission safely.** A client-generated UUID and a unique database constraint prevent duplicate applications. Reusing the UUID with changed fields returns a conflict.
- **Protect a human decision.** A PostgreSQL row lock serializes competing reviewers. Comparing the submitted task ID with the active one also rejects an old browser tab after a return and resubmission.
- **Keep the timeline consistent.** A task completion, current stage and business event share a Spring transaction. A rollback test checks all three.
- **Keep the queue cheap to load.** One SQL query reads a projection of the current stage. Opening a case fetches the ordered events. The [architecture guide](docs/architecture.md) explains the trade-offs.

## Tests

Run the integration suite against the separate `loandesk_test` database. Compose starts PostgreSQL if needed. The frontend Docker build also runs the Node tests and TypeScript checks.

```sh
docker compose --profile test run --build --rm tests
```

To run frontend tests and a real browser scenario from the host, start the stack first and use Node.js 24.

```sh
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The [Studio browser test](frontend/e2e/studio.test.mjs) publishes a table, a workflow and a case plan. For a local run, export the same `STUDIO_ADMIN_KEY` used by Compose. This scenario skips local publishing if the variable is missing. It adds sample models and runs to the connected development workspace.

The [original browser test](frontend/e2e/workflow.test.mjs) creates one fictional case in the running demo, takes it through a return and both approval levels on mobile, then reopens the decision on desktop. The [Java tests](backend/src/test/java/com/tawsif/loandesk/LoanProcessTest.java) run the actual Flowable engine and PostgreSQL. They cover both sides of the limit, declines, permissions, stale tasks, retries, simultaneous submissions and decisions, HTTP validation and rollback.

To exercise the deployed demo in Chromium, run the following from `frontend` after installing the browser. The test uses fictional data in a fresh tab and verifies that a second visitor cannot see it.

```sh
LOANDESK_URL=https://loandesk-tawsif113.vercel.app npm run test:e2e
```

## Deploy the showcase

Deploy from the repository root. [vercel.json](vercel.json) selects the Vite build for the UI and [Dockerfile.vercel](backend/Dockerfile.vercel) for the Spring Boot service. API requests reach the backend on the same origin. The image starts a temporary PostgreSQL instance on loopback. No external database account or application secrets are required for this mode.

To update the existing deployment using the Vercel CLI, sign in, select the team that owns the project and link the repository root to the existing project.

```sh
vercel link --project loandesk-tawsif113
vercel deploy --prod
```

## Develop locally

Use Docker for PostgreSQL and start the two apps in separate terminals. The database alone is sufficient for the Java integration suite.

```sh
# Repository root
docker compose up -d --wait db

# Terminal 1 · JDK 21 and Maven 3.9
export STUDIO_ADMIN_KEY="$(openssl rand -hex 32)"
cd backend
mvn test
mvn spring-boot:run

# Terminal 2 · Node.js 24, from the repository root
cd frontend
npm ci
npm run dev
```

The [Compose file](docker-compose.yml) publishes only loopback ports. Local defaults are user `loandesk`, password `loandesk_demo`, database `loandesk`. Configure `DB_PASSWORD` before the first database startup. For an external PostgreSQL instance set `DB_URL`, `DB_USER`, `DB_PASSWORD` and a **separate** `TEST_DB_URL` for Maven tests. The app expects JDBC URLs. Set `DEMO_SEED=false` to start an empty workspace on a fresh database.

## Troubleshooting

- Inspect startup with `docker compose logs -f backend db`. Check whether ports 5173, 8080 or 5433 are already in use. Stop the Compose frontend and backend before using the local dev servers.
- If the test database is missing on a reused volume, run `docker compose exec db createdb -U loandesk loandesk_test`. The [initialization script](db/init.sql) runs only on a fresh volume.
- To stop the app while keeping cases, run `docker compose down`. The named PostgreSQL volume persists. Seeds run only when the application table is empty.
- If a second tab has already completed a task, refresh the case, inspect the latest note and decide whether another action is still needed.
