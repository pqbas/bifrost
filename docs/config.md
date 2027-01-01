# Configuration

Environment variables and tools that Google Cloud and the cloud check add, the server log, and the import alias of the server code. The rest stays as it is.

## Environment variables

| Variable | Values | Default | Use |
| --- | --- | --- | --- |
| `BIFROST_GCLOUD_BIN` | Command or path | `gcloud` | Google Cloud CLI to run |
| `BIFROST_SIMULATED_CLOUD` | `1` | off | Simulates AWS, Google Cloud and Terraform. No cloud tool is run |
| `BIFROST_SIMULATED_GCLOUD` | `ready`, `other-account`, `missing`, `logged-out`, `no-access`, `check-failed` | `ready` | State of the simulated Google login. An unknown value counts as `ready` |
| `BIFROST_SIMULATED_GCLOUD_FILE` | Path to a text file | none | Changes that state while the server runs. See "Simulated Google Cloud" |
| `BIFROST_SIMULATED_KEYS_FAIL` | `aws`, `gcp` or `aws,gcp` | none | Clouds where the simulated `keys` step fails. Unknown values are ignored |
| `BIFROST_SIMULATED_SQL_PASSWORD_FAIL` | `read`, `store`, `user`, `timeout` or `wait` | none | Point where the simulated Cloud SQL password fails. An unknown value is ignored |
| `BIFROST_SIMULATED_SQL_FILE` | Path to a JSON file outside the projects folder | none | Keeps the simulated secrets and database users. See "Simulated Cloud SQL passwords" |
| `BIFROST_SIMULATED_CLEANUP_FAIL` | `backup`, `plans` or `backup,plans` | none | Old copies of the password that the simulation can't delete. Unknown values are ignored |
| `BIFROST_SIMULATED_CLOUD_FILE` | Path to a JSON file | `.simulated-cloud.json` in the projects folder | What exists in the simulated cloud. See "Simulated cloud check", "Simulated adoption" and "Simulated billing" |
| `BIFROST_CLOUD_CHECK_SECONDS` | Whole number from 1 to 86400 | `300` | Seconds between the checks of an open project. Empty means the default |

- Every variable of the table that starts with `BIFROST_SIMULATED_` is ignored unless `BIFROST_SIMULATED_CLOUD=1`.
- Any other value of `BIFROST_CLOUD_CHECK_SECONDS` stops the server at startup with `BIFROST_CLOUD_CHECK_SECONDS must be a whole number from 1 to 86400, got {value}`.

## Server log

The server writes one entry to stdout or stderr for each failure below, in development and in the installed app. No variable sets the level or turns it off. The desktop app already saves that output in its `server.log` and this doesn't change, so the contract, and its acceptance, end at stdout and stderr. Lines the server already printed for other reasons stay as they are.

### Format

```text
2026-12-30T15:04:05.123Z warn [diagram] /projects/Shop/diagram.json: not valid JSON
2026-12-30T15:04:05.130Z error [http] GET /api/projects/p1/diagram failed: stored diagram /projects/Shop/diagram.json is invalid
    at get (/app/file-repository.ts:23:29)
```

- The first line is `{time} {level} [{module}] {message}`. `{time}` is ISO 8601 in UTC with milliseconds and `{level}` is `warn` or `error`.
- `{message}` takes one line. Line breaks and other control characters in it become spaces.
- An `error` continues with its stack, always indented with at least 4 spaces. Without a stack, the only line that follows is `(no stack)`, also indented. A `warn` has no more lines.
- When an `error` has a `cause`, its stack is always followed by a line `Caused by: {message of the cause}` and the stack of the cause, all indented. A cause without a stack leaves only the `Caused by:` line, and one that is not an `Error` is written as text. Causes of causes follow in the same way, up to 5 in total.
- Control characters inside a stack line become spaces, so text from an error can't look like a new entry.

### Entries

| Failure | Level | Module | `{message}` |
| --- | --- | --- | --- |
| A batch of the deploy log can't be written | `error` | `deploy` | `deploy log of run {runId} could not be written: {error message}` |
| The record of a run can't be written, in the same queue | `error` | `deploy` | `record of run {runId} could not be written: {error message}` |
| A listener of deploy events throws | `error` | `deploy` | `deploy event listener of project {projectId} failed: {error message}` |
| A request ends in 500 | `error` | `http` | `{METHOD} {path} failed: {error message}` |
| Reading the deployment fails when choosing the deploy target | `warn` | `deploy` | `{path of deployment.json}: {cause}` |
| Reading the settings fails when choosing the deploy target | `warn` | `deploy` | `{path of settings.json}: {cause}` |
| `settings.json`, `deployment.json`, `cloud-record.json`, `cloud-check.json` or a `run.json` is corrupt or unreadable | `warn` | `deploy` | `{path}: {cause}` |
| `diagram.json` is corrupt or unreadable | `warn` | `diagram` | `{path}: {cause}` |
| `terraform/.bifrost-generated.json` is corrupt or unreadable | `warn` | `terraform` | `{path}: {cause}` |
| The handoff manifest in `code/` is corrupt or unreadable, or `code/` or a folder inside it can't be read | `warn` | `handoff` | `{path}: {cause}` |
| The web reports a crash | `error` | `web` | The `message` of the report, followed by its `stack` |

- `{path}` of a request is its URL path without `?` or anything after it. `{path}` of a file is absolute.
- `{cause}` of a `warn` is one of these texts, never the message of the parser, which can quote the file:
  - `not valid JSON`
  - `not the expected format`, when it is JSON but Bifrost discards the whole file. Discarding only some of its items logs nothing.
  - `cannot be read ({code})`, with the system code, such as `EACCES`, or `unknown error` without one.
- Each `error` is written exactly once: one per request that ends in 500, per batch or record that can't be written, per listener and event that fails, and per accepted crash report.
- Each `warn` is written once per failed read. How many times an operation reads a file is not part of the contract, so it leaves one or more entries for that file, equal except for the time.
- Choosing the deploy target adds no entry of its own for a read that the workspace already logged.
- Any other file inside `code/` that can't be read leaves no `warn`. The operation answers as it does today, and leaves the `error` of the request if it ends in 500.
- A path that doesn't exist logs nothing, including when its parent folder is missing. A new project logs no `warn` or `error` in normal use.

### What doesn't change

- Every fallback, status and response body stays as it was. A failure to write the log never changes the result of an operation.
- When a listener throws, the others still receive the event. When the deploy log can't be written, the run continues.
- A listener that throws and a server log that can't be written can't be provoked through the API. They are checked in tests that use those parts of the server directly, with a listener or an output that fails.
- A corrupt diagram leaves its `warn`, and also the `error` of the request when it ends in 500. The response still explains what is invalid, but neither entry repeats any value of the file, not even in the stack.

### What is never logged

Request bodies, headers, query strings, environment variables and file contents never appear in these entries. The `message` and `stack` of a web crash are the only exception. A file path may include a folder that was set with a variable.

- Bifrost never adds that data to an entry. When the text of an error that Bifrost creates quotes it, the response stays as it is today and the entry leaves that part out of the message, the cause and the stack, as with a corrupt diagram.
- An unexpected error from the runtime or a library is logged with its own text, after replacing the secrets below. Bifrost can't tell whether that text quotes other data, so it doesn't filter it further. This is the limit of the promise above.

In every entry, web crashes included, each secret is replaced with `[redacted]` in the message, the cause, the stack and the paths. The rest of the text stays.

| Secret | What is replaced |
| --- | --- |
| API token | The current token of the server |
| Saved service keys | Every key saved in Bifrost when the entry is written, of any project and service, with 8 characters or more |
| Other service keys | Words that start with `sk-`, `sk_live_`, `sk_test_`, `rk_live_`, `rk_test_`, `whsec_`, `napi_`, `sbp_` or `sb_secret_` and have at least 16 more characters, and JSON Web Tokens, which are three parts joined by dots where the first two start with `eyJ` |
| AWS access key id | `AKIA` or `ASIA` followed by exactly 16 capital letters or digits |
| AWS secret key and session token | The value after `aws_secret_access_key`, `aws_session_token`, `SecretAccessKey` or `SessionToken` and `=` or `:`, in any case, with or without quotes around the name or the value, and with or without spaces around the sign |
| AWS secret key without a name | A run of exactly 40 letters, digits, `/` or `+`, with a capital letter, a small letter and a digit, that doesn't start with `/` |
| Google credentials | Words that start with `ya29.`, `1//`, `GOCSPX-` or `AIza` and have at least 16 more characters, and whole `PRIVATE KEY` blocks, also with `\n` written as text. A block without its `END` line is replaced from its `BEGIN` line to the end of the text |
| Credentials in the environment | The values of `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `GOOGLE_OAUTH_ACCESS_TOKEN` and `GOOGLE_CREDENTIALS` in the server, with 8 characters or more |
| Authorization | The value after `Bearer`, in any case, and one or more spaces |

Where each secret starts and ends:

- **Exact values:** the API token, the saved keys and the environment values are replaced wherever they appear, even inside a longer word.
- **Words with a prefix and JSON Web Tokens:** they start at the beginning of the text or after a character that is not a letter or digit, and continue over letters, digits, `_`, `-` and `.`. A final `.` is not part of the word.
- **AWS access key id:** it has no letter or digit right before or after it.
- **Run of 40:** it has no letter, digit, `/` or `+` right before or after it. Any other character, such as a quote, `=`, `:`, `,` or `.`, limits it.
- **Value after a name or `Bearer`:** with an opening quote, it ends at the same quote or at the end of the line. Without one, it ends at a space, a line break, a quote, `,`, `;`, `&`, `)`, `]`, `}` or the end of the text. A quote written as `\"` counts as a quote.

Other rules:

- Only the secret is replaced. The name, `Bearer`, the quotes and the characters that limit it stay, as in `SecretAccessKey: "[redacted]"`. When secrets overlap, they may share one `[redacted]`.
- A key deleted or replaced in Bifrost is no longer known, so it is only replaced when another rule of the table matches it.
- Secrets are replaced before the text is split into lines, so one that spans several lines is replaced whole.
- If the saved keys can't be read, the entry is still written with the other rules applied.
- A saved key under 8 characters is not replaced, because replacing such short text would make the log unreadable.

## Deploy settings

Saved per project in `deploy/settings.json`. The file gains an optional `gcp` with `project` and `region`. A file without it is valid and means no Google Cloud target was chosen.

- There is no default Google Cloud project, and Bifrost doesn't take it from `gcloud config`.
- The app suggests `us-central1` as the region. Nothing is saved until the person chooses a project.
- The app offers at least these regions: `us-central1`, `us-east1`, `us-east4`, `us-west1`, `us-west2`, `northamerica-northeast1`, `southamerica-east1`, `southamerica-west1`, `europe-west1`, `europe-west2`, `europe-west3`, `europe-west4`, `europe-southwest1`, `asia-south1`, `asia-northeast1`, `asia-southeast1`, `australia-southeast1`.

## Google credentials

- Bifrost uses the Application Default Credentials that `gcloud auth application-default login` leaves on the computer. It never asks for them, copies them, stores them, logs them or returns them.
- Any access token used to check the account lives only in memory.
- The account shown in the app is the one Terraform uses. These variables of Bifrost's own environment are not passed to `gcloud` or Terraform: `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CREDENTIALS`, `GOOGLE_OAUTH_ACCESS_TOKEN`, `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT`, `GOOGLE_PROJECT`, `GOOGLE_CLOUD_PROJECT`, `GCLOUD_PROJECT`, `GOOGLE_REGION`, `GOOGLE_ZONE`, and any starting with `CLOUDSDK_AUTH_` or `CLOUDSDK_CORE_`.
- Terraform receives the target as `TF_VAR_gcp_project` and `TF_VAR_gcp_region`, only when Google Cloud is a target of the run.

## Simulated Google Cloud

With `BIFROST_SIMULATED_CLOUD=1` the whole flow works with no Google or AWS account and no `gcloud` or AWS CLI installed.

| `BIFROST_SIMULATED_GCLOUD` | Result of the Google checks |
| --- | --- |
| `ready` | Account `simulated@example.com`, projects `sandbox-project` and `simulated-project`. Any other project gives `gcp_project_inaccessible` |
| `missing` | `gcloud_missing` |
| `logged-out` | `gcloud_login_required` |
| `no-access` | Same account, an empty project list, and `gcp_project_inaccessible` for every project |
| `other-account` | Same as `ready`, with the account `other@example.com` |
| `check-failed` | `gcp_check_failed`, with `simulated failure` as the short reason |

- **Changing the state:** `BIFROST_SIMULATED_GCLOUD_FILE` is read again on every Google check. Its content, without surrounding spaces, is one of the values above and wins over `BIFROST_SIMULATED_GCLOUD`. If the file is missing or empty, the variable applies.
  - Writing `other-account` between reviewing and starting or approving gives the 409 of a changed account.
  - Writing `logged-out` while a run is in `review` makes the approval fail with `gcloud_login_required`, and the run stays in `review`.
- A block whose name contains `fail` fails in `apply`, as in AWS, and the rest stay tracked.
- Outputs whose name contains `url` get a simulated `https://` value.
- The `keys` step runs and stores no external service key anywhere. Each key that would be written logs the same line as in a real deploy, one per secret and cloud, so the log shows where each key went.
- In a cloud listed in `BIFROST_SIMULATED_KEYS_FAIL`, the `keys` step fails on its first key with `Simulated failure storing the {key label} in {AWS or Google Cloud}.` That message is part of `run.error`. In `gcp`, a Cloud SQL password counts as a key, and its `{key label}` is `Cloud SQL "{name}" password`.
- `GET /api/system/tools` keeps reporting the tools really installed.

### Simulated Cloud SQL passwords

The simulation generates a password with the same rules and logs the same lines as a real deploy. The password is random and opens nothing real. The simulated Google keeps its secrets and users in memory and forgets them when the server restarts, unless `BIFROST_SIMULATED_SQL_FILE` is set. That file is the only place where the simulation writes a password, and it plays the part of Google, not of Bifrost.

```json
{
  "{projectId}": {
    "secrets": {
      "sim-db_password_secret_name": [
        { "state": "destroyed" },
        { "state": "enabled", "value": "k3…" }
      ]
    },
    "users": {
      "sim-db_connection_name": { "app": "k3…" }
    }
  }
}
```

- `secrets` goes by `{secret}` and `users` by `{instance}`, both as defined in [api.md](api.md). In simulation they are `sim-{id}_password_secret_name` and `sim-{id}_connection_name`.
- Versions go from the oldest to the newest. `state` is `enabled`, `disabled` or `destroyed`, and a destroyed version has no `value`.
- The file is read again on every operation, so a test can change it while the server runs. Setting the last version to `disabled` or `destroyed` makes the next deploy generate a new password. A missing or empty file means nothing is stored.
- Deleting `google_secret_manager_secret_version.{id}__password` in `apply` destroys the enabled versions of that secret. Deleting the secret or the instance removes its entry. Deleting only `google_sql_user.{id}` leaves the user.

**Failures:** with `BIFROST_SIMULATED_SQL_PASSWORD_FAIL`, the first Cloud SQL block that reaches that point fails with its message in [api.md](api.md). External service keys are stored before it. `BIFROST_SIMULATED_KEYS_FAIL` with `gcp` wins over it.

| Value | Result |
| --- | --- |
| `read` | Fails before anything is stored, whether or not the secret has a version. The short reason is `simulated failure` |
| `store` | Fails only when a new password has to be stored. Same short reason |
| `user` | Fails after the password is stored or kept, and leaves the user as it was. Same short reason |
| `timeout` | As `user`, at once, with the short reason of the 2 minutes without confirmation |
| `wait` | Google never confirms the user, so the step waits until the run is cancelled or the 2 minutes pass |

### Simulated state and old copies

- `deploy/simulated-state.json` plays the part of `deploy/terraform.tfstate`, and `deploy/simulated-state.json.backup` that of its backup. An `apply` with changes first copies the state to the backup. One without changes leaves the backup as it is.
- Each entry of `resources` in the state is `{ "address", "type" }`, with an optional `password`. The simulation never adds `password`, but keeps it when it copies the entry.
- `plan.tfplan` includes the entries of the state it was planned from, under `prior_state.resources`.
- Cleaning follows the rules of the data model on these files, and messages show these paths. In simulation, a `google_sql_user` always counts as holding a password.
- With `BIFROST_SIMULATED_CLEANUP_FAIL`, `backup` keeps the backup and `plans` keeps every plan that should be deleted. The run fails with the message of the data model.

**Preparing a project of an earlier version:** deploy a diagram with a Cloud SQL block and `BIFROST_SIMULATED_SQL_FILE` set. Then, with no run active:

1. Add these entries to `resources` in `deploy/simulated-state.json`, all with the same `password`: `random_password.{id}__password`, `google_sql_user.{id}` and `google_secret_manager_secret_version.{id}__password`.
2. Copy that file to `deploy/simulated-state.json.backup`.
3. In `BIFROST_SIMULATED_SQL_FILE`, use that password as the enabled version of the secret and as the password of the user.

If the diagram didn't change, the plan of the next deploy deletes those three resources and nothing else. To have an old saved plan too, start a deploy, discard it in `review` and deploy again.

### Evidence for the password rules

| Rule | How it is accepted |
| --- | --- |
| The user has the password of the secret, a new deploy keeps it, its format, one per block | Reading `BIFROST_SIMULATED_SQL_FILE` after each deploy |
| It doesn't appear in the project folder, logs, API or MCP responses, or the published repo | Searching them for the values in that file, which is left out of the search |
| It doesn't appear in arguments, environment variables or error messages of the real Google adapter | Automated tests that replace Google and its tools with a local fake that records what it receives, also with answers that repeat the password |
| Terraform never receives it | Reading the generated files. They have none of the resources and arguments ruled out in "Cloud SQL password" of the data model |

No test uses a real cloud. That Google itself accepts the password is outside what these tests prove.

## Simulated billing

With `BIFROST_SIMULATED_CLOUD=1`, the file of `BIFROST_SIMULATED_CLOUD_FILE` accepts three more optional keys. They are read again on every operation, so a test can change them while the server runs. Google is never contacted.

```json
{
  "billing": { "sandbox-project": "missing", "simulated-project": "active" },
  "failBilling": ["google_storage_bucket.uploads"],
  "failBillingIn": "summary"
}
```

| Value of a project in `billing` | Result of `GET …/deploy/gcp/billing` |
| --- | --- |
| `active`, not listed, or any other value | `active` |
| `missing` | `missing` |
| `unchecked` | `unchecked` |
| `wait` | Doesn't answer until the file gives the project another value. Then it answers with that value in 1 second or less, with no time limit for the wait |

- The state of the login goes first. With `missing`, `logged-out`, `no-access` or `check-failed` in "Simulated Google Cloud", and for a project that is not one of the simulated ones, the result is `unchecked`.
- If the file is not valid JSON or can't be read, the result is `unchecked`. A file that doesn't exist or is empty gives `active`.
- `failBilling` lists exact addresses that start with `google_`. Creating one of them fails, it is not added to the cloud or the state, and the other resources go on. It wins over `failCreate`, `loseCreate` and `waitCreate`. Any other address or a value of another type is ignored.
- `failBillingIn` says where the errors of `failBilling` have Google's code, as the next table says. Without it, or with any other value, it is `summary`.
- A deploy creates its resources one by one, in the order of the `{address}: Plan to create` lines of the log, and logs their errors in that order. So a test knows which error comes first.
- `billing` and `failBilling` are independent. `missing` doesn't make a deploy fail, and `failBilling` doesn't change the warning.

In this table, `{google}` is `Billing must be enabled for activation of service(s) to proceed. UREQ_PROJECT_BILLING_NOT_FOUND (simulated)`.

| `failBillingIn` | The error |
| --- | --- |
| `summary` | A diagnostic with the summary `Error creating {address}: googleapi: Error 400: {google}` |
| `detail` | A diagnostic with the summary `Error creating {address}: googleapi: Error 400 (simulated)` and the detail `{google}` |
| `text` | An error line outside `run.diagnostics`, with two lines of text. The first is `Error creating {address}: googleapi: Error 400 (simulated)` and the second is `{google}` |

| To simulate | How |
| --- | --- |
| Billing linked outside Bifrost | Open the dialog with `missing`, close it, write `active` and open it again |
| A late answer about the previous project | Put the first project in `wait`, open the dialog, choose the other project and then write `missing` for the first one |
| The billing error with a partial deploy | Put one Google Cloud address of the diagram in `failBilling` and deploy |
| The billing error next to another error | Put one address in `failBilling` and another in `failCreate`. The order of the plan says which one comes first |
| The code only in the detail or only in the text | The same as the billing error, with `detail` or `text` in `failBillingIn` |

**Outside what the acceptance tests prove:** they use only this simulation, which has no answers from Google and no real login or token. These two rules are still required. The unit tests of the implementation cover them with made-up answers and a made-up token, without network or `gcloud`:

| Rule | What the unit tests cover |
| --- | --- |
| How each answer from Google becomes `active`, `missing` or `unchecked`, in "Google Cloud billing" of the data model | Every row of its table, the 15-second limit and the second request after `SERVICE_DISABLED` |
| No token or credential in a response, message or log | The made-up token is not in the result or the log when the check succeeds, when Google's refusal repeats the token, or when the connection fails |

That the real Google answers as the data model says is outside what any of these tests prove.

## Simulated cloud check

With `BIFROST_SIMULATED_CLOUD=1`, a check compares `deploy/simulated-state.json` with a simulated cloud kept in the file of `BIFROST_SIMULATED_CLOUD_FILE`. AWS and Google Cloud work the same way and no tool runs.

```json
{
  "access": { "aws": "ready", "gcp": "logged-out" },
  "failCreate": ["aws_sqs_queue.orders_dlq"],
  "projects": {
    "{projectId}": [
      {
        "address": "aws_sqs_queue.orders",
        "type": "aws_sqs_queue",
        "name": "orders",
        "tags": { "ManagedBy": "bifrost", "Project": "shop", "BifrostProjectId": "{projectId}" }
      }
    ]
  }
}
```

- The file is read again on every operation, so a test can change it while the server runs. `access` and each of its clouds are optional and mean `ready`. `failCreate` is optional and means an empty list.
- `apply` adds, updates and removes entries as it does in the state, with the tags or labels of "Orphans" in the data model and the project slug. A check never writes this file.
- If a project has no key in `projects`, the resources of its simulated state count as existing and unchanged. An empty list means that nothing exists.
- `tags` holds the tags in AWS and the labels in Google Cloud. The key in `projects` only says where the check looks. Ownership is proven by `tags`.
- **Cloud name:** `name` is the name of the resource in the simulated cloud. A deploy gives the part of the address after the type, with `_` changed to `-`, so `aws_sqs_queue.orders_dlq` is named `orders-dlq`. An `aws_s3_bucket` without `bucketName` adds `-` and 26 generated digits, because its real name also ends in a generated part. With a `bucketName` written by the person, `name` is exactly that `bucketName`, without digits.
- **Without `name`:** in this file or in the simulated state, it is the one the `address` alone gives, with 26 zeros as the generated digits of a bucket. An entry for a bucket with `bucketName` needs its `name`. `apply` always writes `name` in both.
- **Identity:** `type` and `name` identify a resource. An entry is tracked when the simulated state has a resource with the same two. `address` only fills a missing `name`, and is optional when there is one.
- **Block of an orphan:** found by `type` and `name` with the rule of the data model. A bucket with `bucketName` fits only the same exact `name`. Any other fits every `aws_s3_bucket` without `bucketName` for which its `name` starts with the fixed part, `-` included. So `orders-eu-{digits}` fits both `orders` and `orders_eu`, and if both are generated it goes to `others`.
- **Address shown for an orphan:** the Terraform address of the matched resource. Without a match, its cloud identifier, which here is `{type}/{name}`, such as `aws_sqs_queue/old-orders`.

| To simulate | Change in the file |
| --- | --- |
| A resource deleted outside Bifrost | Remove its entry |
| A resource changed outside Bifrost | Add `"changed": true` to its entry |
| A block created only in part | Before deploying, list in `failCreate` the address of one of its resources |
| An orphan of a block | Add an entry with the tags of the project and the `type` and `name` of a resource of the block that is not in the state |
| An orphan of a block that is deployed | Add an `aws_s3_bucket` with the tags of the project and the name of the block's bucket with other digits. The block must not have `bucketName` |
| An orphan without a block | Add an entry with the tags of the project and a `name` that no diagram or run generates |
| A resource that is not from Bifrost | Add an entry without `tags`, or with the id of another project |
| No credentials, no answer and other failures | Set the cloud in `access` |

| `access` | Result of the check of that cloud |
| --- | --- |
| `ready` | It answers |
| `missing` | `tool_missing` |
| `logged-out`, `expired` | `login_required` |
| `other-account` | `wrong_account` |
| `denied` | `access_denied` |
| `no-answer` | `no_answer`, at once |
| `failed` | `check_failed`, with `simulated failure` as the short reason |
| `wait` | It never answers, so the check stays in progress until it is cancelled or gives `no_answer` after 2 minutes |

- An unknown value counts as `ready`. `access` affects only checks, not runs.
- When `access` is `ready` for Google Cloud, the simulated Google login also applies. `missing` gives `tool_missing`, `logged-out` gives `login_required`, `no-access` gives `wrong_account` and `check-failed` gives `check_failed`. `other-account` answers, because that account can access the project.
- **Partial creation:** creating a resource whose exact address is in `failCreate` fails with `simulated failure creating {address}`, and it is added neither to the cloud nor to the state. The other resources of the plan go on, and the run ends as `failed`. Once the address is removed from the list, the next deploy creates it.
- **Orphan from a failed run:** a resource whose address contains `orphan` is created in the simulated cloud, but the step then fails and it is not added to the state. The run ends as `failed`, as with `fail`.
- **Deploying again:** the plan of a deploy also creates the tracked resources that no longer exist and updates the changed ones, which removes `changed`. Creating a resource whose `type` and `name` are in the cloud but outside the state fails with `simulated conflict: {address} already exists in the cloud`. The run then tries to adopt it, as "Simulated adoption" says, and if it can't, it stays as an orphan. A bucket without `bucketName` gets new digits, so it never conflicts. One with `bucketName` conflicts like any other resource.
- **Destroy:** it removes the tracked resources from the cloud. Orphans stay.

## Simulated adoption

With `BIFROST_SIMULATED_CLOUD=1`, a conflict starts the same adoption as in a real deploy, with the rules of "Adoption" in the data model. The proof is read from the `tags` of the entry in `BIFROST_SIMULATED_CLOUD_FILE` with the same `type` and `name`. No tool runs.

- `{name}` in messages is the simulated cloud name, so `aws_iam_role.orders` is shown as `IAM role "orders"`.
- Adopting adds the resource to `deploy/simulated-state.json` with its `type` and `name`. Its entry in the cloud stays, loses `changed` and gets the tags that a deploy of this project writes.
- `access` doesn't affect the adoption, as in the rest of a run.

The file accepts five more optional keys. They are also read again on every operation. Unknown values and addresses are ignored.

```json
{
  "loseCreate": ["aws_iam_role.orders"],
  "waitCreate": ["aws_lambda_function.orders"],
  "readTags": { "aws_iam_role.orders": "wait" },
  "adoptPlan": { "aws_sqs_queue.jobs": "delete" },
  "failRetry": { "aws_iam_role.orders": "conflict" }
}
```

| Key | Effect |
| --- | --- |
| `loseCreate` | Creating that exact address adds it to the cloud with the tags of the project, but then fails with `simulated failure creating {address}` and it isn't added to the state. The other resources go on and the run ends as `failed`. If the address is also in `failCreate`, that one wins |
| `waitCreate` | Creating that exact address adds it to the cloud with the tags of the project, but then never finishes and it isn't added to the state. The other resources go on, and the run stays in `apply` until it is cancelled or the server closes. Its entry in `run.plan.resources` is saved as `running` before the wait, and is still `running` when the run ends. If the address is also in `failCreate` or `loseCreate`, those win |
| `readTags` | Result of reading the tags of that address. `failed` gives `unreadable`, with `simulated failure` as the short reason. `missing` gives `not_found`. `wait` never answers, so it lasts until the run is cancelled or 30 seconds pass |
| `adoptPlan` | Changes only the new plan of an adoption, with the values of the next table. Other plans don't change |
| `failRetry` | Result of that address in the retry, if the new plan includes it. `conflict` fails with the text of a conflict, `failed` fails with `simulated failure adopting {address}`, and `wait` doesn't finish until the run is cancelled. In the three cases the address isn't added to the state |

| `adoptPlan` value | The address must be | Effect |
| --- | --- | --- |
| `delete`, `replace` | Tracked or about to be adopted | The new plan also deletes or replaces it, so the reason is `unsafe_plan` |
| `omit` | About to be adopted | The new plan doesn't include it, so the reason is `unsafe_plan`, with the message that starts with `Terraform could not include`. If another address has `delete` or `replace`, the message is the one that names what would be deleted or replaced |
| `fail` | Tracked or about to be adopted | The new plan can't be made. The run ends as `failed` with `simulated failure planning {address}` in `run.error`, `adoption.status` is `failed` and nothing is adopted. It wins over the other values, and if several addresses have it, the first in alphabetical order is used |

- If the `type` and `name` are already in the cloud but outside the state, creating the resource is a conflict, even if its address is in `loseCreate` or `waitCreate`.
- `loseCreate` acts on one address, while a block with `orphan` in its name leaves all its resources outside the state, including types that can't be adopted.
- Adopting is not creating, so `loseCreate`, `waitCreate` and `orphan` don't affect a resource that is being adopted.

| To simulate | How |
| --- | --- |
| A resource left by an earlier run | Put its address in `loseCreate` and deploy. The next deploy conflicts and adopts it. Remove it from the list before creating it again after a destroy |
| An older resource, with proof | The same, and before the second deploy remove `BifrostProjectId` or `bifrost-project-id` from its `tags` |
| An older resource, with an interrupted run as proof | Put its address in `waitCreate` and deploy. When its entry is `running`, cancel the run, which ends as `cancelled`, or close the server, and the run is `failed` when it starts again. Then remove the project id from its `tags` and deploy. The deploy conflicts and adopts it |
| An older resource, without proof | Before the first deploy, add an entry with its `type` and `name` and the tags of the project without the id. Deploying again gives the same rejection |
| An earlier run no longer kept | Delete its folder in `deploy/runs` with the server stopped. The resource needs the id of the project in its `tags` |
| Not from Bifrost | Add an entry without `tags` |
| From another project or tool | Change the id, the slug or `ManagedBy` in its `tags`, also after a run with `loseCreate`. The slug only counts without the id |
| Unsupported type | Use `loseCreate`, or add an entry, with a resource of another type, such as `aws_sqs_queue.jobs` |
| S3 bucket with a fixed name | Write a `bucketName` in the block, put `aws_s3_bucket.{id}` in `loseCreate` and deploy. The next deploy conflicts and is rejected with `unsupported_type`, and the bucket stays as an orphan |
| Several conflicts | Put several addresses in `loseCreate` |
| Mixed failure | Leave one address outside the state, and put another one that is still to be created in `failCreate` |
| Unsafe plan | `adoptPlan` with `delete` or `replace` |
| New plan that leaves a resource out | `adoptPlan` with `omit` |
| New plan that can't be made | `adoptPlan` with `fail` |
| Another conflict in the retry | `failRetry` with `conflict` |
| Cancelling an adoption | `wait` in `readTags` or in `failRetry`, and cancel |
| Proof that changes during the review | Edit the `tags` while the run is in `review`, and approve |

**Two blocks on the same resource:** the simulated cloud can't reproduce `already_tracked`, because each block gets its own name there. It is accepted only with automated tests that prepare the state and the conflicts by hand, with all the tags of this project:

| Prepared case | Expected result |
| --- | --- |
| The state has the resource at another address | The conflict has `already_tracked`, and nothing is adopted |
| Two conflicts with the same type and cloud name | Both have `already_tracked`, and nothing is adopted |
| Any of the two, plus a conflict that could be adopted | The last one has `outcome` `not_adopted` and `reason` `null`, and nothing is adopted |

How the real adapters recognize conflicts, read tags and adopt is accepted with automated tests that replace the CLIs, Terraform and Google with local fakes. They include the conflict texts of the four types and the two of S3 buckets, `BucketAlreadyExists` and `BucketAlreadyOwnedByYou`. No test uses a real cloud.

## Simulated partial runs

With `BIFROST_SIMULATED_CLOUD=1`, the file of `BIFROST_SIMULATED_CLOUD_FILE` accepts two more optional keys to reproduce the cases of "Project state" in the data model. They are also read again on every operation. An unknown address or a value of another type is ignored.

```json
{
  "failPlan": true,
  "failDelete": ["aws_sqs_queue.orders"]
}
```

| Key | Effect |
| --- | --- |
| `failPlan` | With `true`, the first plan of every deploy or destroy fails with `simulated failure planning` and the run ends as `failed`. It touches neither the cloud nor the state. The new plan of an adoption is not affected |
| `failDelete` | Deleting that exact address fails with `simulated failure deleting {address}`. The resource stays in the cloud and in the state, the other resources go on and the run ends as `failed`. It applies to a destroy and to a deploy that deletes it |

| To simulate | How |
| --- | --- |
| A deploy that fails on one resource | Put its address in `failCreate` and deploy |
| A deploy cancelled halfway | Put one address in `waitCreate`, deploy, wait until its entry is `running` and the others are `done`, and cancel |
| A deploy that fails in a later step | Deploy a diagram with an `externalService`, with its cloud in `BIFROST_SIMULATED_KEYS_FAIL` |
| A run that ends before touching the cloud | Use `failPlan`, or turn on the plan review and discard |
| A deploy that creates nothing | Put every address of the diagram in `failCreate` |
| A destroy that fails halfway | Deploy, put one address in `failDelete` and destroy |
| A run that waits for approval | Turn on the plan review and deploy. For the review of an adoption, also follow "Simulated adoption" |
| Records that can't tell what is missing | With the server stopped, delete the folders in `deploy/runs` of a project with resources |
| An unreadable deciding run | Deploy with success, add a block, deploy with its address in `failCreate`, stop the server and replace the `run.json` of that last run with `{` |

**Runs of an older version:** make the run, stop the server, edit its `run.json` in `deploy/runs/{runId}` and start the server. The differences are in "Runs of older versions" of the data model.

| To simulate | Edit | Result |
| --- | --- | --- |
| An old partial deploy that tells what is missing | In a deploy that failed on one resource, remove `steps` | Partially deployed, with that resource missing |
| An old partial deploy that doesn't tell it | Same, and remove `status` from every entry of `plan.resources` | Partially deployed, with `known: false` |
| An old deploy that the app closed halfway | In a deploy that failed on one resource, remove `steps` and set the `status` of the run to `applying` | As the first row, with `failed` in `stack.run.status` |
| An old complete deploy | In a deploy that succeeded, remove `steps` and set the `status` of the run to `applied` | Deployed, with nothing missing |

## Server imports

For people who change the code. Nothing here changes how Bifrost runs.

### The alias

`#server/{path}` is the module at `apps/server/src/{path}`, from any file in `apps/server`. For example, `#server/features/deploy/domain/deployment.js` is `apps/server/src/features/deploy/domain/deployment.ts`.

- It is declared in the `imports` field of `apps/server/package.json`. TypeScript `paths` alone is not enough, because only TypeScript reads it.
- `{path}` ends as the relative import did, so a `.ts` module is still written with `.js`.
- It resolves the same way in `bun run typecheck`, `bun test`, `bun run dev` and the binary of `bun run app:build`. It also works when a file of another package imports a server file by relative path, as some MCP tests do.
- It is private to `apps/server`. The `exports` of the package don't change, and other packages keep importing as they do today.
- Test helpers have a replacement too, because their deep imports also go away. The builder chooses its name, such as `#tests/{path}` for `apps/server/tests/{path}`, and declares it in the same field. Code in `src` never uses it.

How to import a module that is two or more folders up:

| Where the module is | How |
| --- | --- |
| `apps/server/src` | `#server/{path}` |
| `apps/server/tests`, such as helpers and fixtures | The alias of the tests |
| Anywhere else in `apps/server` | An entry in the same `imports` field |
| Another package of the repo | Its package name, such as `@bifrost/shared` |
| Anywhere else in the repo | No alias can reach it. The case of the root `package.json` is described in the rule |

### The rule

No code file under `apps/server/src` or `apps/server/tests` imports, re-exports or mocks a module with a path that climbs two or more folders, which means a relative path with two or more `..` segments.

A code file ends in `.ts` (`.d.ts` included), `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` or `.cjs`. Other files, such as `.tmpl` and `.snap`, are text and the rule doesn't apply to them.

| Case | Result |
| --- | --- |
| `import … from "../../x.js"`, with or without `type`, and `import "../../x.js"` | Not allowed |
| `export … from "../../x.js"`, with or without `type` | Not allowed |
| `import("../../x.js")`, as a call or inside a type | Not allowed |
| `require("../../x.js")`, also as `import x = require("../../x.js")` | Not allowed |
| `mock.module("../../x.js", …)`, and the same path in `jest.mock` or `vi.mock` | Not allowed |
| The same with single quotes, a template without `${}`, line breaks inside the statement, or a deeper path | Not allowed |
| `./x.js` and `../x.js` | Allowed |
| `#server/…`, the alias of the tests, and packages such as `@bifrost/shared` | Allowed |
| `../../` in a comment or in any other text, such as `join(import.meta.dir, "../../src")`, generated Terraform or a hostile path used as test data | Allowed |
| `require.resolve("../../x")`, `import.meta.resolve("../../x")` and `new URL("../../x", import.meta.url)` | Allowed, because they give a path and don't import |
| `/// <reference path="../../x.d.ts" />` and `declare module "../../x.js"` | Allowed, because they aren't imports |
| `import()`, `require()` or a mock call with a path in a variable or an expression | Allowed, even if that path was built with `../../` |

The rule has no exceptions by file. That includes `apps/server/src/version.ts`, which reads the `package.json` of the repo root:

- The version the server reports is still the `version` of the root `package.json`, not the one of `apps/server/package.json`, which a release doesn't bump.
- The desktop binary still has that version built in, and doesn't look for a `package.json` when it runs.
- The target of an entry in `imports` can't leave `apps/server`, so an alias can't point to that file directly.
- The builder chooses how to read it, and may change `version.ts` and the build configuration for that, as little as possible. What `version.ts` exports stays the same.

### The structure test

A test in `apps/server/tests/unit/structure/` checks the rule, and runs with `bun test`.

- It reads every code file under `apps/server/src` and `apps/server/tests`, itself included, each time it runs. A new file needs no registration.
- It passes when no file breaks the rule.
- It fails when at least one does, and its output has the path of each of those files from the repo root, such as `apps/server/src/features/deploy/routes.ts`.

### What doesn't change

- The API, the files Bifrost saves, the generated Terraform and the starter code are the same as before.
- For the Terraform and the starter code, the proof is that the existing snapshots in `apps/server/tests` don't change and the existing tests pass with the same expectations. Outputs they don't cover need no other comparison, because only import paths change.
- No module moves or changes its name, and no package is added.
- `apps/web`, `apps/mcp` and `packages/shared` have no changes.

### What the change contains

- Import, re-export and mock paths in `apps/server/src` and `apps/server/tests`.
- The configuration that the aliases need.
- What `apps/server/src/version.ts` needs to follow the rule, as described above. It is the only change of code beyond a path.
- The structure test, and the other tests approved for this change.
- This section of `docs/config.md`, and the rule in the root `CLAUDE.md`.

The root `CLAUDE.md` gains this bullet under Rules: "**Server imports:** import server modules with `#server/…`, never with `../../` or deeper."
