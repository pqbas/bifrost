# API

Local HTTP API and MCP tools.
This file covers what Google Cloud, the cloud check, the project state, the server log, the canvas undo and the setup guide change. Endpoints not mentioned here stay as they are. Types are in [data-model.md](data-model.md).

All paths need the API token, as today. `{id}` is a project id. An unknown project gives 404.

## Errors

The body stays `{ "error": string, "code"?: string }`. Google Cloud errors carry these codes:

| Status | `code` | When | `error` |
| --- | --- | --- | --- |
| 503 | `gcloud_missing` | `gcloud` can't be run | `Could not run "{binary}". Install the Google Cloud CLI or set BIFROST_GCLOUD_BIN.` |
| 400 | `gcloud_login_required` | No Application Default Credentials, or they expired | `You are not signed in to Google Cloud or the session expired. Run "gcloud auth application-default login" and try again.` |
| 400 | `gcp_target_missing` | No Google Cloud project chosen | `Choose the Google Cloud project and region first.` |
| 400 | `gcp_project_inaccessible` | The project doesn't exist, is not active or the account can't see it | `{account} can't access the Google Cloud project {project}. Choose another project or ask its owner for access.` |
| 503 | `gcp_check_failed` | Google didn't answer or answered something unexpected | `Could not check the Google Cloud account: {short reason}. Try again.` |

They are checked in the order of the table. No error includes a token or any other credential.

A response with status 500 keeps its status and body, and also leaves an `error` entry in the server log. Responses with 4xx or 503 leave no `error` entry. See "Server log" in [config.md](config.md).

## Web crashes

`POST /api/web/crashes`

Receives a crash caught by the web error screen and writes it to the server log.

```json
{ "message": "Cannot read properties of undefined (reading 'nodes')", "stack": "TypeError: Cannot read…\n    at Canvas (http://127.0.0.1:4000/assets/index.js:10:5)" }
```

| Field | Type | Rule |
| --- | --- | --- |
| `message` | string, required | 1 to 2000 characters, and not only spaces |
| `stack` | string, required | 0 to 16000 characters. Empty when the thrown value has no stack |

- Characters are counted as JavaScript's `length` does.
- Other fields are accepted and ignored. They are never logged.
- Success: 204 without a body, after leaving exactly one `error` entry with module `web`.
- The report is only logged. It is not saved anywhere else or returned by any endpoint.

Errors are checked in this order. None of them logs a `web` entry or any part of the report, and `error` never repeats what was sent.

| Status | When | `error` |
| --- | --- | --- |
| 403, 415, 401 | Host, origin, `Content-Type` or API token not accepted | As in every other endpoint |
| 413 | The body is over 131072 bytes, with or without `Content-Length` | `The crash report is too large.` |
| 400 | The body is not JSON | `body must be JSON` |
| 400 | The body is not an object | `The crash report must be an object.` |
| 400 | `message` breaks its rule | `message must be a string of 1 to 2000 characters` |
| 400 | `stack` breaks its rule | `stack must be a string of up to 16000 characters` |

### What the web sends

- Each time an `ErrorBoundary` catches a crash it sends one report, with the API token. Drawing the error screen again sends nothing. A new crash after a retry sends a new report.
- `message` is the message of the error, or the thrown value as text when it is not an `Error`. When that is blank or can't be turned into text, it is `Unknown error`.
- `stack` is the stack of the error, or `""`.
- The web shortens long values to fit the limits, without cutting a word in half, because half a secret can't be recognized and redacted. `message` is cut at a space, or becomes `Message too long` when there is none to cut at. `stack` keeps only whole lines from the start. A `PRIVATE KEY` block can still lose its end, so the server also redacts what is left of one, as "What is never logged" in [config.md](config.md) explains.
- The error screen appears without waiting for the answer. If sending fails, for any reason or status including 401, the web doesn't retry, reload, show a message or throw another error.

## Diagram

`PUT /api/projects/{id}/diagram` and `POST /api/projects/{id}/diagram/changes` accept the kinds, properties and zones in the data model.

- `POST …/changes` with a refused wire gives 400 with the reason of `checkConnection`, and saves nothing.
- `PUT` keeps saving diagrams with refused wires. They appear in `GET /api/projects/{id}/terraform` as warnings with `blocksDeploy: true`.
- `PUT` with blocks of both clouds gives 200.

### Undo on the canvas

- **Shortcut:** Cmd+Z on macOS and Ctrl+Z elsewhere, in the project view. There is no redo.
- **What it reverts:** the last local change of the diagram. That covers adding, deleting, moving, renaming or editing blocks, wires and zones, and `Clear diagram`. A deleted block comes back with its settings and wires.
- **Repeating it:** each press reverts the change before, up to the last 100 steps.
- **Grouping:** changes less than 500 ms apart that don't add or remove items are one step. Adding or deleting an item is always its own step. One drag or one resize is a single step, even with a pause while the button is held.
- **Changes from elsewhere:** changes from the MCP or another window are never undone, and an undo keeps them. One that arrives during a drag splits that drag into two steps.
- **Saving:** the result is saved like any other change of the canvas, with the same `PUT`.
- **When it does nothing to the diagram:** with the focus in a text field, where the browser undoes the text, while a dialog or the setup guide is open, and with nothing left to undo.
- **Lifetime:** the history lives in the page's memory. A reload or opening another project empties it.

## Deploy status

`GET /api/projects/{id}/deploy`, also sent in the `status` event. New fields:

```json
{
  "settings": { "profile": "default", "region": "us-east-1", "reviewPlan": false, "gcp": { "project": "shop-dev", "region": "us-central1" } },
  "targets": { "deploy": ["aws", "gcp"], "destroy": ["gcp"] }
}
```

- `targets` follows "Targets of a run" for the saved diagram and the tracked resources at the time of the response.
- `settings.gcp`, `run.clouds`, `run.gcp` and `deployment.gcp` follow "Deploy records".
- This endpoint never runs `gcloud`, the AWS CLI or Terraform.
- `sync` is described in "Cloud check", and `stack` in "Project state".

## Deploy settings

`PUT /api/projects/{id}/deploy/settings`

```json
{ "profile": "default", "region": "us-east-1", "reviewPlan": true, "gcp": { "project": "shop-dev", "region": "us-central1" } }
```

- `gcp` omitted keeps the saved value. `null` clears it.
- Response: 200 with the deploy status. The value is remembered per project after a restart.
- Saving doesn't check the login or access to the project.

| Status | When | `error` |
| --- | --- | --- |
| 400 | `gcp` is not an object or `null`, or has other fields | `gcp must be {project, region} or null` |
| 400 | `project` doesn't match `^[a-z][a-z0-9-]{4,28}[a-z0-9]$` | `gcp.project must be a Google Cloud project id` |
| 400 | `region` doesn't match `^[a-z]+-[a-z]+\d{1,2}$` | `gcp.region must look like us-central1` |
| 409 | Google resources are tracked and `project` or `region` changes, or `gcp` is `null` | `There are resources deployed in {project} ({region}). Destroy them before changing the Google Cloud project or region.` |
| 409 | An operation is in progress | As today |

The existing rule for the AWS region applies only while AWS resources are tracked.

## Google Cloud projects

`GET /api/projects/{id}/deploy/gcp/projects`

Lists the active Google Cloud projects the signed-in account can see, sorted by `id`.

```json
{ "account": "ana@example.com", "projects": [{ "id": "shop-dev", "name": "Shop dev" }] }
```

- `projects` can be empty. The app also lets the person type a project id.
- Errors: `gcloud_missing`, `gcloud_login_required`, `gcp_check_failed`.

## Google Cloud identity

`GET /api/projects/{id}/deploy/gcp/identity`

Checks the login and access to the saved project, and returns what the person must confirm.

```json
{ "account": "ana@example.com", "project": "shop-dev", "region": "us-central1" }
```

- `account` belongs to the Application Default Credentials that Terraform will use, not to the active account of `gcloud config`.
- Errors: all the codes in "Errors".

`GET …/deploy/identity` and `GET …/deploy/profiles` stay for AWS only.

## Google Cloud billing

`GET /api/projects/{id}/deploy/gcp/billing`

Says whether the saved Google Cloud project has active billing. Only the Deploy dialog uses it.

```json
{ "project": "shop-dev", "billing": "missing" }
```

| Field | Type | Rule |
| --- | --- | --- |
| `project` | string | The project that was checked, which is the one saved when the request arrived |
| `billing` | `active`, `missing` or `unchecked` | As "Google Cloud billing" in the data model says |

- A check that fails is not an HTTP error. It gives 200 with `unchecked`, also when `gcloud` is missing, the login expired or the account can't access the project.
- The response has only these two fields. It never includes the billing account, Google's answer or a credential.
- Every request asks Google again. Nothing is stored or reused, so billing linked outside Bifrost shows as soon as Google reports it.
- It only reads. It enables no API, changes no setting and starts no run. It works the same while a run is in progress.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `gcp_target_missing` | No Google Cloud project is saved. Same `error` as in "Errors". `gcloud` is not run and Google is not contacted |
| 404 | As today | Unknown project |

`POST …/start` and `POST …/runs/{runId}/approve` don't check billing and are never refused because of it.

## Start a run

`POST /api/projects/{id}/deploy/start`

```json
{
  "kind": "destroy",
  "account": "123456789012",
  "gcp": { "account": "ana@example.com", "project": "shop-dev", "region": "us-central1" },
  "confirm": "destroy"
}
```

- `account` confirms AWS and `gcp` confirms Google Cloud. Exactly the targets of the run must be confirmed.
- `confirm: "destroy"` is still required when `kind` is `destroy`.
- Response: 202 with the run. `run.clouds` and `run.gcp` are already filled.
- An AWS-only project sends and receives the same as before.

These errors create no run and start no Terraform command. When several apply, the first one wins:

| Status | When | `error` or `code` |
| --- | --- | --- |
| 400 | `gcp` is not `{account, project, region}` with non-empty strings | `gcp must be the confirmed {account, project, region}` |
| 400 | AWS is a target and `account` is missing | `account must be the confirmed 12-digit AWS account id` |
| 400 | Google Cloud is a target and `gcp` is missing | `gcp must be the confirmed {account, project, region}` |
| 400 | `account` or `gcp` confirms a cloud that is not a target | `{AWS or Google Cloud} is not a target of this run. Review the target and confirm again.` |
| 400 | Deploy with a refused wire between AWS blocks only | As today |
| 400 | Deploy with any other blocking warning | `Cannot deploy: {message of the first one}`, in the order set in "Warnings" of the data model |
| 400 | Deploy with an external service whose key is not saved | As today |
| 400, 503 | The Google check fails | A code in "Errors" |
| 409 | The confirmed Google account, project or region differs from the current one | `You confirmed {account}, {project}, {region}, but the current target is {account}, {project}, {region}. Review it and confirm again.` |
| 409 | Google resources are tracked in another project or region | Same text as in "Deploy settings" |

- `gcloud` runs only when Google Cloud is a target, and the AWS CLI only when AWS is.
- The AWS login is still checked in the `prepare` step, before any resource is touched in either cloud.
- A different Google account can deploy or destroy if it can access the same project.

## Steps, approval and results

- Steps are the same: `prepare`, `init`, `validate`, `plan`, `review`, `apply`, `outputs`, `keys`. A run with both targets has one plan and one log.
- `prepare` logs `Google account {account}, project {project}, region {region}.` when Google Cloud is a target.
- `POST …/runs/{runId}/approve` checks both identities again. If the Google account or project changed, or the check fails, it gives 409 or the code in "Errors", and the run stays in `review`.
- Each entry of `run.plan.resources` has its own `status` and `nodeIds`, so what the run did to each block is known in both clouds. The state of a block comes from "Cloud check", not from the run.
- If the `apply` of a deploy fails only because resources already exist, the run may adopt them and go on, as "Adoption" says.
- If `apply` fails for any other reason or is cancelled, the run ends as `failed` or `cancelled` and `deployment.resources` lists what was created in both clouds. `targets.destroy` includes those clouds, and a destroy removes them.
- Destroy deletes only resources tracked in `deployment.resources`. Enabled Google APIs stay enabled.
- `run.outputs` and `deployment.outputs` include the Cloud Run URLs.
- The `keys` step is present in a deploy when the diagram has an `externalService` or a `cloudSql` block. It stores the AWS keys first, then the Google Cloud ones, and then sets the Cloud SQL passwords, which count as keys of Google Cloud. A failure stops the rest of the keys of that cloud, but the other cloud is still attempted.
- If it fails in any cloud, the run ends as `failed` and `run.error` has the message of each cloud that failed. The keys already stored and the resources stay. Deploying again stores every external service key again and completes the Cloud SQL passwords, also when the plan has no changes.
- Each key stored in Google Cloud logs `{key label} stored in {secret} (Google Secret Manager).`, where `{secret}` is the part of the `{id}_secret_name` output after the last `/`. The AWS line stays as it is. The value is never logged.

### Cloud SQL passwords in the `keys` step

The rules are in "Cloud SQL password" of the data model. `{label}` is `Cloud SQL "{name}" password`, with the name of the block. `{secret}` is the part of the `{id}_password_secret_name` output after the last `/`, and `{instance}` the part of `{id}_connection_name` after the last `:`.

| Moment | Log line |
| --- | --- |
| A new password was stored | `{label} stored in {secret} (Google Secret Manager).` |
| The secret already had one | `{label} kept from {secret} (Google Secret Manager).` |
| The user accepts it | `{label} set for user {userName} in {instance}.` |

Each block logs one of the first two lines and then the third.

If something fails, the run ends as `failed`, the `keys` step is `failed` and `run.error` includes one of these:

| Failure | Message |
| --- | --- |
| Reading the secret | `Could not read the {label} from Google Secret Manager: {short reason}.` |
| Storing the password | `Could not store the {label} in Google Secret Manager: {short reason}.` |
| Setting it on the user | `Could not set the {label} for user {userName}: {short reason}.` |
| Missing output | `Could not find the secret or the instance for the {label} in the Terraform outputs.` |

- `{short reason}` never contains the password or an access token. If Google's answer includes one, the reason is only the exit code or HTTP status.
- When Google doesn't answer in time, `{short reason}` is `no answer from Google after 30 seconds` for the secret and `Google did not confirm the change after 2 minutes` for the user.
- A failed read doesn't generate a new password.
- If old copies of the password can't be deleted, `run.error` has the message in "Projects deployed by an earlier version" of the data model, after the ones of each cloud and separated by a space. The failed step is `keys`, or `outputs` when the run has no `keys` step.
- `run` and `deployment` gain no fields.

**Cancelling during `keys`:** `POST …/runs/{runId}/cancel` works as in any other step. Bifrost stops waiting for Google and starts nothing else. The run and the `keys` step end as `cancelled`, with `Cancelled by the user.` in `run.error`. The resources stay, and the next deploy completes the passwords, also when the plan has no changes.

**Notice before a migration:** when the plan of a deploy deletes the `google_secret_manager_secret_version.{id}__password` of a `cloudSql` block that is still in the diagram, the `plan` step logs this `warn` line for each one, after the plan summary:

`Cloud SQL "{name}": this deploy changes its password and keeps the database and its data. The app can't open new connections until the deploy ends, and code that keeps the password in memory must be restarted.`

It is in the log while the run waits in `review`. If the project deploys without a review, it is logged before `apply` and doesn't stop the run. The confirmation dialog doesn't change.

### Billing error in a deploy

This applies when a run with `kind: "deploy"` and Google Cloud as a target ends as `failed`, and an error of the step that failed contains `UREQ_PROJECT_BILLING_NOT_FOUND` in its summary, its detail or, for an error line outside `run.diagnostics`, in any line of its text. That error is a "billing error". `{project}` is `run.gcp.project`.

`{explanation}` is:

`The Google Cloud project {project} has no active billing account, so Google refused the deploy. To link one, open https://console.cloud.google.com/billing/linkedaccount?project={project}, choose "Link a billing account" and select an active account. Then deploy again.`

| The error that `run.error` would have without this rule | `run.error` |
| --- | --- |
| A billing error | `{explanation}` |
| Another error, and the step also had a billing error | That error unchanged, a space and `{explanation}` |
| Another error, and the step had no billing error | That error unchanged |

When the step has several errors, the error that `run.error` would have is chosen as today, without looking at billing:

1. The first error of the step in `run.diagnostics`, in the order of the log. If an `apply` also has conflicts, it is the first one that is not a conflict, as "Other errors" of "Adoption" says. A billing error is not a conflict.
2. If there is none, the first line of the first error line outside `run.diagnostics`.

So when a billing error is the chosen one, `run.error` is only `{explanation}`, and the other errors stay in the log. When another error is the chosen one, `run.error` has both. `{explanation}` appears once, even with several billing errors.

- The run panel, the last line of the log (`Bifrost: failed. {run.error}`) and the `Error:` line of `get_deploy_status` show that `run.error`.
- Google's original error stays complete in the log of its step, and in `run.diagnostics` if Terraform reported it as a diagnostic, as today.
- Only the text changes. `run.status`, the steps, `deployment.resources`, `stack` and the rules of "Adoption" stay as they are, so a partial deploy is still reported as partial.
- A destroy, a cancelled run and the runs saved by earlier versions keep their `run.error`.

### Confirmation dialog

- It shows one section per target. AWS shows account, profile and region. Google Cloud shows account, project and region.
- A section is verified when its identity check answered without error. This is automatic and there are no checkboxes.
- The start button is disabled until every section is verified. Pressing it is the person's confirmation of all the targets shown. Destroy also needs the typed word.
- If a check fails, the dialog shows its `error` text in that section.
- A cloud that is not a target is not shown.

### Billing warning

The Google Cloud section of the Deploy dialog shows this warning when the billing of the saved project is `missing`:

| Part | Content | `data-testid` |
| --- | --- | --- |
| Text | `The Google Cloud project {project} has no active billing account, so this deploy will probably fail. To link one, open its billing page in the Google Cloud console, choose "Link a billing account" and select an active account.` | `deploy-gcp-billing-warning`, on the element that holds the text and the link |
| Link | `Open the billing page of {project}`, to `https://console.cloud.google.com/billing/linkedaccount?project={project}`. It opens outside the app and the dialog stays open | `deploy-gcp-billing-link` |

**When it checks:**

| Moment | Billing request |
| --- | --- |
| The Deploy dialog opens with a saved project and Google Cloud is a target | One |
| Google Cloud becomes a target while the dialog is open, with a saved project | One |
| Another valid project is saved from the open dialog | One, after the settings are saved |
| Only the region or the plan review changes | None |
| There is no saved project, or what was typed is not valid | None |
| Google Cloud is not a target of the deploy | None |
| The Destroy dialog | None |

**What it shows:**

| State | Warning |
| --- | --- |
| `missing` for the saved project | Shown |
| `active` or `unchecked` | None |
| The request is in progress | None |
| The request fails, with any status or without an answer | None, as with `unchecked`. It shows no error or notice |
| The project field has a value other than the saved project | None. If the saved value is typed back, the warning returns without another request |

- Saving another project removes the warning of the previous one at once.
- Only the answer to the last request counts, and only if its `project` is still the saved one. Any other answer is ignored, however late it arrives.
- Closing the dialog forgets the result. Opening it again checks again.
- Billing never changes when the start button is enabled, nor the account and project confirmation. The button doesn't wait for the billing check.

## Adoption

When the `apply` of a deploy fails only because resources already exist, Bifrost tries to adopt them and finish the same run. When it starts, the proof, the types and the statuses are in "Adoption" of the data model.

There is no new endpoint, and no request can ask for an adoption or skip its proof. The result is in `run.adoption`, returned wherever a run is returned: the deploy status, the `status` event, the run list and the responses of `start`, `approve`, `cancel` and `discard`.

```json
{
  "run": {
    "status": "succeeded",
    "error": null,
    "adoption": {
      "status": "adopted",
      "message": "Bifrost adopted 1 resource left by an earlier run: API Gateway API \"orders-api-api-gateway\".",
      "resources": [
        {
          "address": "google_api_gateway_api.api_gateway",
          "type": "google_api_gateway_api",
          "cloud": "gcp",
          "name": "orders-api-api-gateway",
          "nodeIds": ["n1"],
          "outcome": "adopted",
          "reason": null
        }
      ]
    }
  }
}
```

A `status` event is sent every time `adoption.status` changes.

### Steps during an adoption

There are no new steps.

| Moment | `run.status` | `review`, if the run has it | `apply` |
| --- | --- | --- | --- |
| Checking the proof and making the new plan | `running` | `succeeded` | `running` |
| Waiting for approval, only with plan review | `review` | `waiting` | `waiting` |
| Applying the new plan | `running` | `succeeded` | `running` |
| Rejected, or the new plan or its `apply` fails | `failed` | `succeeded` | `failed` |
| Cancelled | `cancelled` | `succeeded` | `cancelled` |
| Discarded | `discarded` | `cancelled` | `cancelled` |

- `outputs` and `keys` run only after the retry succeeds. If it doesn't, they are `skipped`.
- `deployment.resources` lists what the first `apply` created as soon as it fails, also while the run waits in `review`.
- The conflict errors of the first `apply` stay in the log and in `run.diagnostics`. `run.error` is `null` if the run succeeds.

### Approve, discard and cancel

| Request | During an adoption |
| --- | --- |
| `POST …/runs/{runId}/approve` | Same responses and errors as the first approval. After the 202 the proof is checked again, and a resource that is no longer adoptable ends the run as `failed` |
| `POST …/runs/{runId}/discard` | The run ends as `discarded` and adopts nothing. What the first `apply` created stays |
| `POST …/runs/{runId}/cancel` | While `running`, stops the adoption. The run ends as `cancelled` with `Cancelled by the user.` in `run.error`. In `review` it discards, as today |

### Texts

| Value | Content |
| --- | --- |
| `{resource}` | `{type label} "{name}"`, such as `IAM role "orders"`. For an unsupported type, `S3 bucket "{name}"` if it is an `aws_s3_bucket` and `{Terraform type} "{name}"` for the rest, or its address if `name` is `null` |
| `{count}` | `1 resource`, `2 resources` |
| `{list}` | Every `{resource}`, in the order of `adoption.resources` and separated by `, ` |
| `{cloud}`, `{place}` | As in "Reasons a cloud could not be checked" |
| `{advice}` | `If you don't need it, delete it in {cloud}. If you do, change its name in the diagram. Then deploy again.` |

**Why a resource can't be adopted:**

| `reason` | Message |
| --- | --- |
| `unsupported_type` | `{resource} already exists in {cloud}, and Bifrost can't adopt that type of resource yet. {advice}` |
| `already_tracked` | `{resource} is already used by another block of this project. Give each block a different name and deploy again.` |
| `not_found` | `{cloud} says that {resource} already exists, but Bifrost can't find it in {place}. Wait a minute and deploy again.` |
| `unreadable` | `{resource} already exists, but Bifrost could not read its tags in {cloud}: {short reason}. Check your access and deploy again.` |
| `other_tool` | `{resource} already exists in {cloud} and is managed by another tool, so Bifrost didn't adopt it. {advice}` |
| `other_project` | `{resource} already exists in {cloud} and belongs to another Bifrost project, so Bifrost didn't adopt it. {advice}` |
| `not_proven` | `{resource} already exists in {cloud}, and Bifrost can't prove that it created it. {advice}` |
| `unsafe_plan` | `Adopting {list} would delete or replace {addresses}, so Bifrost didn't apply the plan. Review the changes in the diagram and deploy again.` |

- `run.error` has the message of each resource with a `reason`, in the order of `adoption.resources`, followed by `Nothing was adopted.`, all separated by a space. `unsafe_plan` gives a single message for all.
- `{addresses}` lists what the plan deletes or replaces, sorted and separated by `, `. If the plan is unsafe only because it doesn't adopt every resource, the message is `Terraform could not include {list} in the new plan, so Bifrost didn't apply it. Deploy again.`
- `{short reason}` is `no answer after 30 seconds` when the cloud doesn't answer. It never contains a credential, a token or the value of a tag. If it can't be made safe, it is only the exit code or HTTP status.

**`adoption.message`:**

| `status` | Message |
| --- | --- |
| `checking` | `Some resources already exist in the cloud. Bifrost is checking whether this project created them.` |
| `waiting` | `Bifrost will adopt {count} left by an earlier run: {list}. Approve the plan to continue.` |
| `adopting` | `Bifrost is adopting {count} left by an earlier run: {list}.` |
| `adopted` | `Bifrost adopted {count} left by an earlier run: {list}.` |
| `rejected` | Same text as `run.error` |
| `failed` | `The deploy failed while adopting {list}. {result} Fix the error and deploy again.` |
| `cancelled` | `The adoption was cancelled. {result}` |
| `discarded` | `The plan was discarded. Nothing was adopted.` |

`{result}` is `Nothing was adopted.`, or `Adopted before it stopped: {list of the adopted ones}.`

**Other errors:**

| Case | `run.error` |
| --- | --- |
| `apply` fails with a conflict and also for another reason | The first error that is not a conflict. `run.adoption` is `null` |
| The new plan can't be made | The error of that plan |
| The retry fails and any of its errors is not a conflict | The first error that is not a conflict |
| The retry fails only with conflicts | `{summary of the first one} Bifrost adopts only once per run. Deploy again.` |

### Log

These lines belong to the `apply` step.

| Moment | Level | Line |
| --- | --- | --- |
| The check starts | `note` | `Bifrost: {count} already in the cloud: {list}. Checking whether this project created what is there…` |
| All are adoptable | `note` | `Bifrost: this project created what is there. Preparing a new plan to adopt it…` |
| The new plan is safe | `note` | `Bifrost: new plan ready, {adopt} to adopt, {add} to create and {change} to change.` It counts only the new plan |
| It waits for approval | `note` | The line of the first review |
| At least one was adopted | `ok` | `Bifrost: adopted {count} left by an earlier run: {list}.` It counts and lists only the adopted ones, also when the retry failed |

A rejection is logged by the line every failed run ends with, `Bifrost: failed. {run.error}`.

### On screen

| Place | `data-testid` | Content |
| --- | --- | --- |
| Run in the deploy panel | `deploy-adoption` | `adoption.message`, with `adoption.status` in `data-adoption-status`. Absent when `adoption` is `null` |
| Inside it | `deploy-adoption-resource` | One per entry of `adoption.resources`, with `{resource}` as text, `outcome` in `data-outcome` and `reason` in `data-reason`, empty if `null` |
| Run summary | `deploy-summary` | Adds `{n} adopted` when resources were adopted. They don't count as created or changed |

- It updates without reloading, and shows the same after a reload and when the run is opened from the history.
- When `status` is `rejected`, the message appears in `deploy-errors` and `deploy-adoption` shows only its resources, so it isn't repeated.
- While the new plan waits for approval, the plan shown marks the resources to adopt with the word `adopt`.
- On the canvas, a block with an `adopt` entry is highlighted as "What a run did to each block" of the data model says.

## Project state

Whether the project is deployed, partially deployed or not deployed. Rules and types are in "Project state" of the data model.

`GET /api/projects/{id}/deploy`, the `status` event and each project of `GET /api/projects` gain `stack`, of type `ProjectStack`:

```json
{
  "stack": {
    "state": "partially_deployed",
    "resources": 12,
    "run": { "id": "20261230T150000000Z-a1b2c3", "kind": "deploy", "status": "failed" },
    "missing": {
      "known": true,
      "resources": [
        {
          "address": "aws_sqs_queue.orders",
          "type": "aws_sqs_queue",
          "action": "create",
          "blocks": [{ "nodeId": "n1", "name": "orders" }]
        }
      ],
      "steps": []
    }
  }
}
```

- For the same project and moment, `stack` is identical in the three places, also before the project is opened.
- There is no new endpoint and no new error. Reading `stack` starts nothing and contacts no cloud.
- `run`, `lastRun`, `deployment`, `busy` and `sync` keep their meaning. `run` and `lastRun` are the last run, which may not be `stack.run`.
- `cloud.resources` equals `stack.resources`. So `DELETE /api/projects/{id}` of a partially deployed project gives the same 409 without the project name, and accepts the same `confirm`, as a deployed one.

### Texts of the project state

| `state` | `{state text}` |
| --- | --- |
| `deployed` | `Deployed` |
| `partially_deployed` | `Partially deployed` |
| `not_deployed` | `Not deployed` |
| `in_progress` | `Deploying`, or `Destroying` if `stack.run.kind` is `destroy` |

**`{missing summary}`**, only when partially deployed. The first row that applies wins:

| Case | Text |
| --- | --- |
| `known` is `false` | `missing items unknown` |
| Resources, and `stack.run.kind` is `deploy` | `1 resource missing`, `2 resources missing` |
| Resources, and `stack.run.kind` is `destroy` | `1 resource left to delete`, `2 resources left to delete` |
| Steps | `{step title} not finished`, with the titles separated by `, ` |

`{step title}` is the one of the deploy panel for that kind of run, such as `Store API keys`, `Read outputs` or `terraform apply`.

**`{reason}`**, only when partially deployed. `{kind}` is `deploy` or `destroy`:

| `stack.run` | Text |
| --- | --- |
| `failed` | `The last {kind} that touched the cloud failed before finishing.` |
| `cancelled` | `The last {kind} that touched the cloud was cancelled before finishing.` |
| `discarded` | `The last {kind} that touched the cloud was discarded before finishing.` |
| `review` | `The last {kind} that touched the cloud is waiting for approval to finish.` |
| `null` or `succeeded` | None |

**`{missing item}`**, one per entry of `missing`:

| Entry | Text |
| --- | --- |
| Resource with blocks | `{address} ({block names}): {left}`, with the names separated by `, ` |
| Resource without blocks | `{address}: {left}` |
| Step | `{step title}: not finished` |
| `known` is `false` | A single one, `Bifrost can't tell what is missing from its records.` |

`{left}` is `not created`, `not updated`, `not deleted`, `not replaced` or `not adopted`, by `action`.

**`{last run}`** depends on the last run of the project and is never shown while `in_progress`. `{kind}` is the one of that run:

| Status of the last run | Text | Tone |
| --- | --- | --- |
| `failed` | `Last {kind} failed` | `danger` |
| `cancelled` | `Last {kind} was cancelled` | `warn` |
| `review` | `Last {kind} is waiting for approval` | `warn` |
| Any other | None | None |

### Project state on screen

| Place | `data-testid` | Content |
| --- | --- | --- |
| Status bar | `status-deploy` | `{state text}` with `stack.state` in `data-stack-state`. It adds ` · {n} resources` when deployed, with `1 resource` in singular, ` · {missing summary}` when partially deployed and `…` while in progress |
| Each project of the list | `project-stack` | The same text and `data-stack-state`, without the resource count when deployed. It replaces `project-deployed` and the texts `Draft` and `Failed` |
| Status bar and each project | `status-last-run`, `project-last-run` | `{last run}`. Absent if there is none |
| Status bar and each project | `status-missing`, `project-missing` | Button with `See what is missing` as text or accessible name, and `aria-expanded`. Only when partially deployed |
| Opened by that button | `missing-detail` | `{reason}` and the items. It closes with the same button and with Escape |
| Inside it | `missing-item` | One per `{missing item}`, with the address in `data-address` or the step in `data-step`. Neither if `known` is `false` |

- The button of the list doesn't open the project, and works with the keyboard.
- `{last run}` never replaces the state. A complete project whose next run fails in the plan shows `Deployed` and `Last deploy failed`.
- The status bar updates without reloading.
- The list asks for the projects when it is opened, when the page is reloaded and after a project is renamed or deleted in it. An open list doesn't change by itself when a run starts or ends. Opening it again or reloading shows the current state.
- **Open detail:** while the project stays partially deployed, `missing-detail` stays open and shows the newest `stack`. When the state becomes any other, such as when a run starts, the button and the detail disappear. If the project is partially deployed again when the run ends, the button comes back with the detail closed. In the list this happens when it asks for the projects.
- `block-sync`, `status-sync` and `project-sync` don't change.
- **Tone:** `status-deploy`, `project-stack` and the `deploy-toggle` button have `data-tone`, by `stack.state`. `status-last-run` and `project-last-run` have the one of their table. The color of the element, or of the dot in `deploy-toggle`, matches its `data-tone`, and each tone has its own color.

| `stack.state` | `data-tone` | Dot of `deploy-toggle` |
| --- | --- | --- |
| `deployed` | `ok` | Yes |
| `partially_deployed` | `warn` | Yes |
| `in_progress` | `run` | Yes |
| `not_deployed` | `idle` | No, even if the last run failed. `{last run}` tells that |

The dot has `data-testid` `deploy-toggle-dot`, and is not in the page when the table says no.

### Project state in `get_deploy_status`

The line that says if a run is in progress is `A run is in progress.` only when `stack.state` is `in_progress`, and `No run in progress.` otherwise, also while a run waits for approval. After it, the text gains these lines, in this order:

| Line | When |
| --- | --- |
| `Project state: {state text}.` | Always |
| `{reason}` | Partially deployed, if there is one |
| `Missing:`, or `Left to delete:` if `stack.run.kind` is `destroy` and `missing.resources` is not empty | Partially deployed |
| `- {missing item}` | One per item, under the previous line. Each block is shown as `{block name}, {nodeId}`, so a resource is `- aws_sqs_queue.orders (orders, n1): not created` |
| `{last run}.` | There is one |

- With several blocks, they are separated by `; `.
- The line that starts with `Deployed: ` now starts with `Recorded resources: {n}`, with the same places and date, so a partial deploy never reads as complete. `{n}` is `stack.resources`, so after a destroy that left 1 of 13 resources it is 1. If `deployment` is `null` the line is `Recorded resources: {n}.`, which replaces `Nothing deployed yet.`
- The rest of the text stays the same, including `Last run:` with its error.
- The description of the tool says that it tells whether the project is deployed, partially deployed or not deployed, and what is missing. It stays read-only.

## Tools

`GET /api/system/tools`

Says which command line tools are installed. It takes one of two optional query parameters.

| Request | Clouds that count | Tools returned, in this order |
| --- | --- | --- |
| `?project={id}` | Those with blocks in the diagram or tracked resources. An `externalService` counts for its clouds | `terraform`, `aws`, `gcloud`, `gh` |
| `?clouds={list}` | Those of the list | `terraform`, then `aws` and `gcloud` only if their cloud is in the list, then `gh` |
| No parameter | None | `terraform`, `aws`, `gcloud`, `gh` |

- `terraform` is always `required`, and `gh` never is. `aws` and `gcloud` are `required` only when their cloud, `aws` or `gcp`, counts.
- **`clouds`:** one or more of `aws` and `gcp`, separated by commas and without spaces, as in `?clouds=aws,gcp`. Order and repeated values don't matter. It needs no project.
- `ready` is `true` when every required tool was found, so a missing `gh` never changes it.
- A tool that isn't found is a normal 200 answer with `found: false`. Nothing is installed and no command of `install` is run.
- The answer has `Cache-Control: no-store`, and each request looks for the tools again.

Errors are checked in this order:

| Status | When | `error` |
| --- | --- | --- |
| 400 | Both `project` and `clouds` are present | `use either project or clouds, not both` |
| 400 | `clouds` is empty, or has an empty or unknown value | `clouds must be a comma-separated list of aws and gcp` |
| 404 | The project doesn't exist | As today |

`GET /api/system/tools?clouds=aws`

```json
{
  "tools": [
    {
      "id": "terraform",
      "label": "Terraform or OpenTofu",
      "found": false,
      "path": null,
      "version": null,
      "required": true,
      "purpose": "Builds the plan and deploys the architecture to your cloud.",
      "install": [
        { "kind": "install", "note": null, "command": "brew tap hashicorp/tap && brew install hashicorp/tap/terraform" },
        { "kind": "install", "note": "Or, with OpenTofu", "command": "brew install opentofu" }
      ],
      "installUrl": "https://developer.hashicorp.com/terraform/install"
    }
  ],
  "ready": false
}
```

The example leaves out `aws` and `gh`, which this request also returns.

### Install steps

`install` is now a list of `InstallStep`, no longer a list of strings, and `installUrl` is new. Both are always present, also for a found tool. Types are in "Tools" in [data-model.md](data-model.md).

| Tool | `kind` | `note` | `command` |
| --- | --- | --- | --- |
| `terraform` | `install` | `null` | `brew tap hashicorp/tap && brew install hashicorp/tap/terraform` |
| `terraform` | `install` | `Or, with OpenTofu` | `brew install opentofu` |
| `aws` | `install` | `null` | `brew install awscli` |
| `aws` | `sign-in` | `Then sign in` | `aws login` |
| `aws` | `sign-in` | `Or sign in with IAM Identity Center` | `aws configure sso` |
| `gcloud` | `install` | `null` | `brew install --cask gcloud-cli` |
| `gcloud` | `sign-in` | `Then sign in` | `gcloud auth application-default login` |
| `gh` | `install` | `null` | `brew install gh` |
| `gh` | `sign-in` | `Then sign in` | `gh auth login` |

| Tool | `installUrl` |
| --- | --- |
| `terraform` | `https://developer.hashicorp.com/terraform/install` |
| `aws` | `https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html` |
| `gcloud` | `https://cloud.google.com/sdk/docs/install` |
| `gh` | `https://cli.github.com/` |

| Tool | `label` | `purpose` |
| --- | --- | --- |
| `terraform` | `Terraform or OpenTofu` | `Builds the plan and deploys the architecture to your cloud.` |
| `aws` | `AWS CLI` | `Reads your AWS profiles and confirms the account before deploying.` |
| `gcloud` | `Google Cloud CLI` | `Confirms your Google account and project before deploying, and builds the images of Cloud Run.` |
| `gh` | `GitHub CLI` | `Publishes the project to GitHub and invites your team.` |

- The answer is the same on every system. The server doesn't look for Homebrew, and `installUrl` is the way for a computer without it.
- The missing-tools dialog shows every step in order, as `{note}: {command}`, or only `{command}` without a note.
- The `doctor` command of the desktop app prints the same lines, joined by `; `.

## Setup guide

A dialog of the web named `Setup guide`, with the steps `welcome`, `tools` and `ready`. What it remembers is in "Setup guide" in [data-model.md](data-model.md). It adds no endpoint, and the server never knows its state.

The list of steps is data. Each step has an id, a short name and a rule that says if it applies to the chosen clouds, and the numbers and the header come from the steps that apply. Today all three always apply.

### Opening and closing

| Event | Result |
| --- | --- |
| The home screen appears for the first time since the page loaded, and the guide isn't complete | It opens at the saved step |
| The app loads with a project open | It doesn't open. It opens if the person then goes to the home screen in the same page load |
| `Setup guide` in the top bar or in the command palette | It opens at `welcome` with the saved clouds, on the home screen or over a project, complete or not |
| `Finish` | It closes and is complete |
| `Skip setup`, Escape, a click outside the dialog, or `Finish later` | It closes. It becomes complete only if the last check is valid and found every required tool |
| The route changes while it is open, as with Back or Forward of the browser | It closes and its completion doesn't change |

- Starting the installed app is a page load like any other, so what the guide remembers also decides what a launch shows.
- Only a change between the home screen, a project or another page counts as a route change. A project created, renamed or deleted from elsewhere doesn't close the guide while the route stays the same.
- Once closed, it doesn't open by itself again until the page reloads, also if a route change closed it.
- It opens as soon as the home screen appears, without waiting for the list of projects or for any tools answer.
- The top bar entry is on every page that has the top bar. The palette command is in the palettes of the home screen and of a project.
- **Generic missing-tools dialog, without a project:** it depends on whether the guide was complete when the page loaded.
  - Not complete: the dialog is never in the home screen during that page load, whatever answers first.
  - Complete: the dialog keeps its rules until the guide is opened by hand. That removes it from the home screen until the page reloads, also after the guide closes.
  - While it is kept out of the home screen, its request `GET /api/system/tools` isn't made there.
- **Dialog of a project:** it keeps its rules. If it is due while the guide is open over that project, it appears when the guide closes.

### Keyboard and focus

- Return does the same as the main button of the step, and nothing while that button is disabled. On a focused button or link it activates that control instead.
- On a cloud checkbox, Space changes it and Return continues.
- Escape closes only the guide. Nothing under it reacts.
- While the guide is open, no shortcut of the app or the canvas works, on the home screen or over a project. That includes opening the command palette, undo and deleting blocks. Shortcuts of the browser and the system keep working.
- Tab moves only between the controls of the guide.
- When the guide opens or changes step, focus moves to the heading of the step, so Return continues right away.
- When it closes, focus goes to the `Setup guide` button of the top bar, however the guide was opened. There are two exceptions:
  - If the dialog of a project appears at that moment, focus goes to that dialog.
  - If a route change closed the guide, the guide doesn't move focus.

### Checking the tools

The guide asks `GET /api/system/tools?clouds={chosen}`, never with `project`.

- **When:** on entering `tools`, on entering `ready` without a valid check, on `Check again` or `Try again`, and when the window gets focus during `tools` or `ready`. `welcome` asks nothing.
- **Valid check:** the last finished request succeeded and was for the clouds chosen now. It lives only in the memory of the page. Closing the guide keeps it.
- **Changing the clouds:** any change discards the check, the notice of a failure and the answer of a request still running. Choosing the same clouds again doesn't bring the check back, so `Skip setup` in `welcome` after a change never completes the guide.
- While a new request runs, the last valid check stays on screen and still counts. Each new request replaces the one still running, whose answer is ignored.
- **Failure:** no complete answer 10 seconds after the request started, a network error, a status other than 2xx or a body that isn't a `ToolsResponse`. It makes the check invalid. An answer that arrives after the 10 seconds is ignored.

What the steps show:

| Check | In `tools` | In `ready` |
| --- | --- | --- |
| First request running, no failure before | `Checking…` instead of the rows, and `setup-check` disabled | `tools` as `Skipped`, with `Checking…` as its next action |
| Valid, nothing running | Rows and `setup-check` | `tools` as `Done` or `Missing` |
| Valid, another request running | The same rows, and `setup-check` disabled | The same as before |
| Failed, nothing running | The notice with `Try again`. No rows, install note or `setup-check` | The same notice, and `tools` as `Skipped` |
| Failed, another request running | The same notice, with its button disabled and saying `Checking…` | The same notice and button, and `tools` as `Skipped` |

The header, the heading and the buttons that move between steps or close the guide are always there.

### Status of each step

| Place | Step | Status |
| --- | --- | --- |
| Header | Before the current one | `Done` |
| Header | The current one | `Current` |
| Header | After the current one | `Upcoming` |
| `ready` | `welcome` | `Done` |
| `ready` | `tools`, with a valid check that found every required tool | `Done` |
| `ready` | `tools`, with a valid check where a required tool is missing | `Missing` |
| `ready` | `tools`, without a valid check | `Skipped` |

The header only says where the person is. Only `ready` says whether something is missing.

### Setup guide on screen

| Place | `data-testid` | Content |
| --- | --- | --- |
| Top bar | `setup-guide-open` | Button `Setup guide` |
| Command palette | none | `Setup guide`, in the group `Actions` |
| Guide | `setup-guide` | Inside the dialog, with the id of the current step in `data-step` |
| Header | `setup-step-{step}` | Item of an ordered list with the number, the name (`Welcome`, `Tools` or `Ready`) and the status as visible text. `data-status` is `done`, `current` or `upcoming`, and the current one has `aria-current="step"` |
| Every step | `setup-heading` | Heading of the step. `Welcome to Bifrost` in `welcome`, `Check your tools` in `tools` and `Review your setup` in `ready` |
| Every step | `setup-skip` | Button `Skip setup` |
| `tools`, `ready` | `setup-back` | Button `Back` |
| `welcome`, `tools` | `setup-continue` | Main button `Continue`. Disabled in `welcome` with no cloud chosen. Never disabled in `tools` |
| `ready` | `setup-finish` | Main button. `Finish` when the check is valid and found every required tool, `Finish later` otherwise |
| `welcome` | `setup-cloud-aws`, `setup-cloud-gcp` | Checkboxes `AWS` and `Google Cloud`, in a group named `Which clouds do you use?`. None is chosen with fresh storage |
| `welcome` | none | `Draw your cloud architecture, deploy it and watch it live, all on one diagram.` and `You can design diagrams without any setup.` |
| `tools` | `setup-tool-{id}` | One row per tool of the answer, in its order, with `label`, `purpose` and the status |
| `tools` | `setup-tool-status` | Inside the row. `Found` with `version`, or `path` if `version` is `null`. `Not found` if it is required, and `Not found, optional` if not |
| `tools` | `setup-tool-command` | Only in rows not found. One per step of kind `install`, with exactly `command` as its text. The `note` is outside this element |
| `tools` | `setup-tool-copy` | Button next to each command, with the text `Copy` and the accessible name `Copy {command}`. It puts exactly `command` on the clipboard, without the note, `$` or a line break |
| `tools` | `setup-tool-link` | Only in rows not found. Link `Official install page` to `installUrl`, opened outside the app window |
| `tools` | `setup-copy-status` | Visually hidden element with `role="status"`. It has the same result text as the last copy button pressed, and is empty otherwise |
| `tools` | `setup-install-note` | `Run this in Terminal, then come back. Bifrost never installs anything for you.` and `These commands use Homebrew. If you don't have it, use the official install page.`, if a tool is not found |
| `tools` | `setup-check` | Button `Check again`, or `Checking…` and disabled while a request runs. Not shown after a failure |
| `tools`, `ready` | `setup-check-error` | Only after a failure, until a request succeeds or the clouds change. `Couldn't check the installed tools.` with the button `Try again`, or `Checking…` and disabled while a request runs |
| `ready` | `setup-summary-{step}` | One per earlier step, with its name, its status as text, `data-status` (`done`, `missing` or `skipped`) and the next action |

- Steps of kind `sign-in` are not shown in the guide.
- **After a copy:** the button says `Copied`, or `Couldn't copy` if the clipboard refuses, and goes back to `Copy` after 1.6 seconds. Another press starts that time again. Its accessible name never changes, and the command is always selectable text.
- The guide shows the same commands on every system and doesn't detect Homebrew.
- A failure shows only `setup-check-error`, never also a toast.
- Every status is written in text. No notice has a colored side stripe.

Next actions of `ready`:

| Step and status | Text |
| --- | --- |
| `welcome`, `Done` | `Clouds: {AWS, Google Cloud or AWS and Google Cloud}. Go back to change them.` |
| `tools`, `Done` | `Everything needed is installed. Create a project to start.` |
| `tools`, `Missing` | `Install {labels of the missing required tools, separated by commas}, then check again.` |
| `tools`, `Skipped` | `Go back to Tools to check what is installed.`, or `Checking…` while the first request runs |

## MCP

There are no new tools, and none can deploy, destroy, publish or choose the deploy target.

| Tool | Change |
| --- | --- |
| `get_catalog` | Says the cloud of each block, `AWS`, `Google Cloud` or `any cloud` for `externalService`, with the Google Cloud kinds, properties and wires |
| `add_block`, `update_block`, `apply_changes` | Accept the Google Cloud kinds and properties |
| `connect_blocks`, `apply_changes` | A refused wire returns an error with the reason of `checkConnection` |
| `get_terraform` | Returns the Google Cloud files and warnings |
| `list_projects`, `get_deploy_status` | Show the Google Cloud project and region when there are any. The status also shows the account |
| `request_deploy` | Lists every blocking warning. If there is none, it names the targets the person must confirm |

Server instructions and tool descriptions speak of AWS and Google Cloud, not of AWS alone.

The text of `get_deploy_status` also gains the lines in "Project state in `get_deploy_status`" and "Cloud state in `get_deploy_status`", and the line `Adoption: {adoption.message}` when the `adoption` of its run is not `null`.

## Cloud check

A check compares the resources of a project with its cloud, only reading. Rules, states and types are in "Cloud state" of the data model.

### In the deploy status

`GET /api/projects/{id}/deploy` and the `status` event gain `sync`, of type `DeploySync`:

```json
{
  "sync": {
    "state": null,
    "checking": false,
    "checkedAt": "2026-12-30T15:00:00.000Z",
    "clouds": [
      { "cloud": "aws", "checkedAt": "2026-12-30T15:05:00.000Z", "attemptedAt": "2026-12-30T15:05:00.000Z", "error": null },
      {
        "cloud": "gcp",
        "checkedAt": "2026-12-30T15:00:00.000Z",
        "attemptedAt": "2026-12-30T15:05:00.000Z",
        "error": { "code": "login_required", "message": "You are not signed in to Google Cloud or the session expired. Sign in and check again." }
      }
    ],
    "blocks": [
      { "nodeId": "n1", "state": "missing", "resources": [{ "address": "aws_sqs_queue.orders", "type": "aws_sqs_queue", "cloud": "aws", "issue": "missing" }] },
      { "nodeId": "n2", "state": null, "resources": [] }
    ],
    "others": []
  }
}
```

- `GET …/deploy` returns the last known result. It never starts a check or contacts a cloud.
- A `status` event is sent when a check starts and when it ends, also when it fails or is cancelled.
- A check is not a run. It doesn't change `busy`, `run`, `deployment` or the run history, and writes nothing in a run log.

### Start a check

`POST /api/projects/{id}/deploy/check`, without body. It answers with the deploy status and doesn't wait for the result.

| Status | When | Effect |
| --- | --- | --- |
| 202 | The project can be checked | Starts a check. `sync.checking` is `true` |
| 202 | A check is already in progress | Starts nothing. That check goes on |
| 200 | The project never started a deploy | Contacts nothing. `sync.checking` is `false` and there is no error |
| 404 | Unknown project | As today |
| 409 | A run is `running` | `code` is `run_in_progress` and `error` is `A run is in progress. The cloud will be checked when it ends.` |

A cloud that can't be checked is not an HTTP error. It appears in `sync.clouds[].error`.

### When a check starts by itself

| Moment | Rule |
| --- | --- |
| The project is opened | A client connects to `GET /api/projects/{id}/deploy/events` |
| While it is open | `BIFROST_CLOUD_CHECK_SECONDS` after the previous check ended, while at least one client is connected to those events |
| A run ends | As `succeeded`, `failed` or `cancelled`, with the project open or not |

- Only a project that started a deploy is checked, whatever its result. It stays so after a destroy and after Bifrost deletes its old runs, as "Deploy record" in the data model says.
- If a check is in progress, no other one starts. If a run is `running`, the check waits until it ends.
- Listing projects, reading any other endpoint and calling any MCP tool never start a check.

### Checks and other operations

- A run in `review` is not executing anything, so it doesn't prevent a check.
- `POST …/start` and `POST …/runs/{runId}/approve` never fail because of a check. They cancel it, wait until it has stopped and go on. If they are then refused for another reason, a new check starts.
- `PUT …/deploy/settings`, deleting the project and GitHub operations are never refused because of a check. Changing the settings cancels it and starts a new one. Deleting the project cancels it.
- A cancelled check leaves the previous result, its times and its errors as they were.
- A check doesn't stop the server from closing. After a restart `checking` is `false`.

### Reasons a cloud could not be checked

`{cloud}` is `AWS` or `Google Cloud`. The first row that applies wins.

| `code` | When | `message` |
| --- | --- | --- |
| `tool_missing` | Terraform or the CLI of the cloud can't be run | `Could not run "{binary}", needed to check {cloud}.` |
| `login_required` | No credentials, or they expired | `You are not signed in to {cloud} or the session expired. Sign in and check again.` |
| `wrong_account` | The credentials belong to another AWS account, or can't access the Google Cloud project | `The current credentials can't check {cloud}, because this project is deployed in {place}.` |
| `access_denied` | The account can't read something the check needs | `The current account has no permission to read the resources in {cloud}.` |
| `no_answer` | The cloud can't be reached, or didn't answer within 2 minutes | `{cloud} did not answer. Check the connection and try again.` |
| `check_failed` | Anything else | `Could not check {cloud}: {short reason}.` |

- `{place}` is `account {account}`, masked as in the other AWS messages, or `project {project}`.
- `{short reason}` never contains a credential, a secret or the value of a property. If it can't be made safe, it is only the exit code or HTTP status.
- If a problem outside the clouds stops the check, such as Terraform missing, every checked cloud gets the error.

### In the project list

Each project of `GET /api/projects` gains `sync`, of type `ProjectSync`, without `blocks` or `others`:

```json
{
  "sync": {
    "state": "synced",
    "checking": false,
    "checkedAt": "2026-12-30T15:00:00.000Z",
    "clouds": [{ "cloud": "aws", "checkedAt": "2026-12-30T15:00:00.000Z", "attemptedAt": "2026-12-30T15:00:00.000Z", "error": null }]
  }
}
```

- Every field has the same value as in the deploy status of that project.
- It comes from the saved result of the last check, also after a restart. The list never contacts a cloud.
- A saved result that can't be read counts as a project never checked, and doesn't make the list fail.

### On screen

| `state` | Text | `data-sync-state` |
| --- | --- | --- |
| `synced` | `Synced` | `synced` |
| `differs` | `With differences` | `differs` |
| `outside_state` | `Exists in the cloud, outside the state` | `outside_state` |
| `missing` | `Missing` | `missing` |
| `not_deployed` | `Not deployed` | `not_deployed` |
| `null`, with an error in one of its clouds | `Could not be checked` | `unchecked` |
| `null`, without errors | `Not checked yet` | `pending` |

| Place | `data-testid` | Content |
| --- | --- | --- |
| Each block on the canvas | `block-sync` | The text of the block, visible or as accessible name, and `data-sync-state` |
| Status bar | `status-sync` | The text of `sync.state` with its `data-sync-state`, `Last successful check: {time}` or `Last successful check: never`, and `Checking…` while `checking` |
| Status bar | `status-sync-count` | Outside `status-sync`. One per state that has blocks, except `synced`, with its `data-sync-state`, the number in `data-count` and the text `{state text}: {count}`, such as `Missing: 2` |
| Status bar | `status-sync-others` | Outside `status-sync`. Only if `others` has entries, with the number in `data-count` and the text `Not attributed to any block: {count}` |
| Status bar | `status-sync-error` | One per cloud with an error, with its `message` |
| Status bar | `sync-refresh` | Button that starts a check. Disabled while `checking`, while a run is `running` and in a project that never started a deploy |
| Each project of the list | `project-sync` | The text of `sync.state` with its `data-sync-state`, `Last successful check: {time}` or `Last successful check: never`, and the `message` of each cloud with an error |

- The canvas and the status bar read the same `sync`, so they never disagree. Both update without reloading.
- **Counts:** they count the blocks of `sync.blocks` by the `data-sync-state` of their `block-sync`, so `unchecked` and `pending` blocks count too. They follow the order of the table of states, and a count of zero is not shown.
- A project that never started a deploy shows only `Not deployed`, without time, error or counts.
- `{time}` is relative, such as `5 min ago`, with the exact time in the `title` of the element.
- The marks of the last run stay as a highlight of what it changed. They never replace or change `block-sync`. A block that the run didn't touch has no mark and keeps its state.

### Cloud state in `get_deploy_status`

The text gains these lines, taken from `sync` of the deploy status. The tool stays read-only and never starts a check.

| Line | When |
| --- | --- |
| `Cloud state: {text}.` | Always. `{text}` is the one of `sync.state` in "On screen" |
| `Last successful check: {checkedAt}.` or `Last successful check: never.` | The project started a deploy |
| `A check is in progress.` | `checking` is `true` |
| `{message}` | One per cloud with an error, with its `message` |
| `- {block name} ({nodeId}): {text}` | One per block of the diagram, under `Blocks:` |
| `- {address}: {text}` | One per entry of `others`, under `Not attributed to any block:` |

- `{checkedAt}` is the ISO time of the API. `{block name}` is the label of the kind when the block has no name.
- In `others`, `{text}` is the one of the state with the same name as `issue`, and `With differences` for `partial`.
