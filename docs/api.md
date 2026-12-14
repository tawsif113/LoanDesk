# REST API walkthrough

[Overview](../README.md) · [Process and data model](architecture.md) · [Request and response types](../backend/src/main/java/com/tawsif/loandesk/ApplicationApi.java)

For model deployment, trial evaluation and instance management see the [Studio API](studio.md#api-reference).

These endpoints are available in the local Compose version. The [public demo](architecture.md#public-demo) keeps visitor data separate and disables the shared application routes.

The base URL is `http://127.0.0.1:8080/api/applications`. Commands use JSON and a demo role in `X-Demo-Role`. Reads are open in this local sandbox. Never provide real applicant information.

| Method | Relative path | Success response |
| --- | --- | --- |
| GET | Base URL without a trailing slash | Array of loans, newest ID first |
| GET | `/{id}` | Loan and oldest-first events |
| POST | Base URL | New or existing detail, submitted by `officer` |
| POST | `/{id}/decisions` | Updated detail after the active user task completes |

The URL takes the numeric loan ID. The UI displays it with an `LD-` prefix. A successful request returns HTTP 200. Timestamps are ISO-8601 instants. The UI converts them to the viewer’s local time.

## Start a case

Run the examples in the same Bash session with curl, jq and Python 3 installed. Start the [local stack](../README.md#quick-start) first.

```bash
base=http://127.0.0.1:8080/api/applications
key=$(python3 -c 'import uuid; print(uuid.uuid4())')
body=$(jq -nc --arg key "$key" '{
  requestId: $key, applicant: "Sample Applicant", purpose: "New equipment",
  amount: 500001, months: 24
}')
submit_loan() {
  curl -fsS "$base" -H 'Content-Type: application/json' \
    -H 'X-Demo-Role: officer' --data "$body"
}
result=$(submit_loan)
id=$(jq -r '.loan.id' <<<"$result")
jq '{loan,events}' <<<"$result"
```

| Field | Constraint |
| --- | --- |
| `requestId` | Client-generated UUID for this logical submission. Retain it for retries |
| `applicant` | Nonblank, up to 80 characters |
| `purpose` | Nonblank, up to 120 characters |
| `amount` | Whole taka, 10,000 to 5,000,000 inclusive |
| `months` | Integer, 3 to 60 inclusive |

To replay the request, run `submit_loan | jq '.loan.id'`. It returns the same case. If you change the amount while keeping the same UUID the server rejects the command. Generate a new UUID for a separate application.

## Return, resubmit and approve

Every decision requires a current `taskId`, an allowed `action` and a nonblank `note` of at most 500 characters. The helper uses the ID from the previous response. In a UI, keep the ID from the screen the reviewer saw. Silently fetching a new task ID before submitting an old decision could bypass the stale-screen check.

```bash
decide_loan() {
  local task command response
  task=$(jq -er '.loan.taskId' <<<"$result") || return 1
  command=$(jq -nc --arg t "$task" --arg a "$2" --arg n "$3" \
    '{taskId: $t, action: $a, note: $n}')
  response=$(curl -fsS "$base/$id/decisions" -H 'Content-Type: application/json' \
    -H "X-Demo-Role: $1" --data "$command") || return 1
  result=$response
  jq '.loan | {id,stage,taskId}' <<<"$result"
}

decide_loan analyst RETURN "Missing statement"
decide_loan officer RESUBMIT "Statement supplied in sample file"
decide_loan analyst VERIFY "Sample file complete"
decide_loan checker APPROVE "Reviewed amount and term"
decide_loan manager APPROVE "Second review complete"
curl -fsS "$base/$id" | jq '.events | map({actor,action,nextStage})'
```

The expected stages are `verify → correct → verify → review → authorize → approved`. The last response has a null `taskId`. With a new request for exactly 500,000, skip the manager call. To explore rejection, replace either approval with `DECLINE` and stop there.

## Read the queue

```bash
curl -fsS "$base" | jq '.[] | {id,applicant,stage,amount,months}'
curl -fsS "$base/$id" | jq '.loan | {processId,taskId,stage}'
```

The `loan` object also includes `purpose` and `submittedAt`. Each event contains `actor`, `action`, `note`, `nextStage` and `occurredAt`. A submitted case has an initial `SUBMIT` event. At the first approval of a larger request, check `nextStage` to distinguish escalation from final approval.

## Failure handling

| HTTP status | Example | Client behavior |
| --- | --- | --- |
| 400 | Missing header, blank note, invalid enum, fractional or out-of-range amount | Fix the request |
| 403 | Analyst tries to complete a manager task | Use the assigned demo role |
| 404 | Unknown application ID | Refresh the queue |
| 409 | Stale or finished task, or a reused UUID with different fields | Reload and review the current case before deciding again |
| 422 | Valid action name at the wrong stage, such as `APPROVE` during verification | Offer the commands for the active task |

Application errors follow Spring’s problem detail format. For example, the service returns a 409 with detail `This task has changed. Refresh the case and review it again.` when a reviewer replays a completed task. The [integration tests](../backend/src/test/java/com/tawsif/loandesk/LoanProcessTest.java) cover these guards.
