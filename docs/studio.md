# Workflow studio

[Open Studio](https://loandesk-tawsif113.vercel.app/#studio) · [Operations](https://loandesk-tawsif113.vercel.app/#operations) · [Local setup](../README.md#quick-start) · [Integration tests](../backend/src/test/java/com/tawsif/loandesk/StudioTest.java)

The same BDT 500,001 loan can go to different reviewers depending on the rule in effect when it starts. This walkthrough changes the rule while the first loan is still open. Both loans use the same process definition.

## Compare two policies

1. Open **Studio → New decision table**. Keep the name *Approval authority*. Choose **Test model** with BDT 500,001. Expect *Branch manager*. Click **Deploy v1**.
2. Return to **Model library → New workflow**. Keep *Working capital loan*. On *Verify documents*, enter **Statement count** as the required field and choose **Number**. Select *Credit assessment*. Confirm its assigned role is **Decision table result** and the table is *Approval authority*. Deploy v1.
3. Choose **Run latest**, set the reference to *Loan A*, keep BDT 500,001 and start. The green highlight marks the verification task. The decision above the diagram shows *Branch manager* and v1. Leave this task open.
4. In **Studio**, open *Approval authority* and choose **Edit as new version**. Change the second upper limit from 500000 to 700000. Test the same amount and deploy v2.
5. Open the *Working capital loan* workflow and start *Loan B* for the same amount. It uses *Credit reviewer* and v2. Select **All runs** to compare the two loans.

| Run | Workflow | DMN policy | Reviewer after verification |
| --- | --- | --- | --- |
| Loan A | Working capital loan v1 | Approval authority v1 | Branch manager |
| Loan B | Working capital loan v1 | Approval authority v2 | Credit reviewer |

Switch to the document analyst, enter a statement count and add a note. **Approve step** opens the task for the chosen reviewer. Finish the review or decline the loan. **Run history** records the role, response, note and time. Use **My tasks** in Operations to filter by the current demo role.

![Process designer showing a required numeric field and a review assigned by a decision table](studio.jpg)

## Investigate an exception

Choose **New case plan**. Deploy *Exception investigation* and start a run. Both *Review evidence* and *Check risk indicators* become active. Complete the risk check first, then switch to the analyst for the evidence task. The case closes after both tasks finish. Reverse the order in a second run. Compare this with a BPMN workflow where only the first eligible task opens.

## What the editors support

| Model | Controls | Engine behavior |
| --- | --- | --- |
| BPMN | Add, drag, reorder and remove up to eight human tasks. Set a minimum loan amount on any task after the first. | A decline ends the process. Approval continues through eligible tasks. Exclusive gateways skip tasks below their minimum. |
| DMN | Assign one of four roles to each of up to ten ascending upper limits. Use whole BDT amounts between 10,000 and 5,000,000. | The first matching row wins. Every limit is inclusive. The final row covers the maximum. A table can also run on its own. |
| CMMN | Add up to eight human tasks with independent role assignments. | Blocking tasks open together. Completing one leaves the others active. |

A task can have one required text, number or date field in addition to its note. Deploy a DMN table first to enable **Decision table result**. All tasks using that option in one model share the same table. Direct role assignments are also available.

**Save draft** keeps one editable draft in the browser tab. **Copy** starts an independent model with a new key. **Edit as new version** can use an older version as the starting point. **Run latest** always starts the most recent release. **Export XML** downloads the engine resource for inspection. The UI stores its own form schema and policy link alongside the XML. An exported process using a policy expects a supplied `route` variable.

These are guided loan editors. The [React controls](../frontend/src/studio/Designer.tsx) build a typed model and the [diagram panel](../frontend/src/studio/Diagram.tsx) renders generated XML using bpmn-js, dmn-js and cmmn-js. The application accepts no raw XML, scripts, custom expressions or uploaded Java delegates. The original **Applications** queue retains its separate [origination process](architecture.md), including its correction loop. Studio releases appear under **Operations**.

## What happens on deployment

1. [StudioModel](../backend/src/main/java/com/tawsif/loandesk/StudioModel.java) validates model keys, labels, field types, role names, task counts and amount bands. [ModelXml](../backend/src/main/java/com/tawsif/loandesk/ModelXml.java) generates the engine resource and diagram coordinates.
2. [StudioEngine](../backend/src/main/java/com/tawsif/loandesk/StudioEngine.java) deploys through Flowable's `RepositoryService`, `DmnRepositoryService` or `CmmnRepositoryService`. All three engines run in Spring Boot.
3. On a new run the application evaluates the latest linked table with `DmnDecisionService`. It records the policy version and returned role, then starts the selected process or case definition by ID with `amount` and `route`. Later edits leave existing instances on their original definition and assignment.
4. Task lists come from the engine. The API checks the active task, assigned role and required field before completing work. Process and case completion are checked against their runtime services.

### Local persistence

Set `STUDIO_ADMIN_KEY` in the shell that starts Compose. Use the same value in **Administrator key** on deployment. If the key is absent, publishing is disabled. You can still test models. To change the key, set a new value and run `docker compose up -d backend`. Keep it out of source control and client build variables.

[StudioApi](../backend/src/main/java/com/tawsif/loandesk/StudioApi.java) records versioned releases in `studio_definition` and run snapshots in `studio_run`. PostgreSQL also stores Flowable's own tables. Publication serializes updates and checks the expected version. The start transaction holds a shared lock while resolving model and policy revisions. Task completion locks the run row, checks the actual task ID and commits the engine changes and run history together. Refresh after a conflict.

The local version is for trusted development. The key gates publication. Reads, starts and task commands use simulated roles. For an internet-facing shared installation, authenticate users, enforce server-side authorization and add operational controls such as request limits and audit retention. Use fictional data.

### Public Vercel sandbox

The [showcase client](../frontend/src/studio/data.ts) stores versions and runs in session storage. A reload retains them. **Reset demo** or closing the tab clears them. [StudioTrial](../backend/src/main/java/com/tawsif/loandesk/StudioTrial.java) deploys under temporary keys, evaluates the path and rolls back the PostgreSQL transaction. Engine IDs can change between clicks. Each request sends model definitions including labels, amount and task choices. The demo keeps references, answers and notes in the tab and substitutes sample form values during replay. The shared model and run endpoints are disabled in this profile.

## API reference

All paths below start with `/api/studio`. Use JSON request bodies. The only Studio endpoint available on the public deployment is `POST /trial`.

| Method and path | Purpose |
| --- | --- |
| `POST /trial` | Test a design with an optional linked table and up to eight moves. Return the definition and run, then roll back. |
| `GET /models` | List published definitions with XML and version history. |
| `POST /models` | Publish with `X-Studio-Key`, `model` and `expectedVersion`. Use zero on first release. |
| `GET /runs` | List run snapshots with current tasks and history. |
| `POST /runs` | Start with `key`, `version`, `reference` and `amount`. |
| `POST /runs/{id}/complete` | Send the active `taskId` and a `move` containing `index`, `actor`, `decline`, `value` and `note`. |

Try this against a running local instance. The response should contain `"route":"manager"`. Change the amount to 500000 for `checker`.

```sh
curl -fsS http://127.0.0.1:8080/api/studio/trial \
  -H 'Content-Type: application/json' -d '{
    "model": {
      "key": "authority", "name": "Approval authority", "kind": "DMN",
      "policy": "", "steps": [],
      "rules": [
        {"maximum": 500000, "role": "checker"},
        {"maximum": 5000000, "role": "manager"}
      ]
    },
    "amount": 500001, "moves": []
  }'
```

The [browser test](../frontend/e2e/studio.test.mjs) exercises the editors, generated diagrams, role switching, form values and out-of-order case completion. The [Java suite](../backend/src/test/java/com/tawsif/loandesk/StudioTest.java) also covers boundary values, rejected updates, stale tasks, trial rollback and in-flight version behavior.
