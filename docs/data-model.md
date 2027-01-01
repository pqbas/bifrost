# Data model

Diagram, blocks, wires, generated Terraform and deploy records.
This file covers Google Cloud and what it changes, the installed tools and the setup guide. AWS behavior not mentioned here stays as it is.

In this file "compute" means Cloud Run and Cloud Functions, and "id" in a resource name means the block identifier Bifrost already derives (`snake_case`, unique in the diagram).

## Clouds

| Id | Label |
| --- | --- |
| `aws` | AWS |
| `gcp` | Google Cloud |

- Every block kind belongs to one cloud, except `externalService`, which belongs to none.
- **Clouds of a diagram:** the set of clouds of its blocks, plus the clouds of each `externalService`.
- **Clouds of an `externalService`:** the clouds of the compute blocks wired to it. It can be both. When it has no accepted wire, it is `gcp` if the diagram has Google Cloud blocks and no AWS blocks, and `aws` in any other case.

## Diagram

`version` stays `1`. The files on disk keep data format `1`, with no migration.

| Field | Change |
| --- | --- |
| `provider` | Optional, `"aws"` or `"gcp"`. Accepted and returned as sent, but it no longer restricts which blocks the diagram holds. Any other value is refused with `unsupported provider {value}` |
| `nodes[].kind` | Accepts the 13 kinds in "Google Cloud blocks" |
| `zones[].provider` | New, optional, `"aws"` or `"gcp"`. Absent means a generic zone. Any other value is refused with `invalid zones` |

- A diagram can mix blocks of both clouds.
- A saved diagram returns every zone with the same `id`, `title`, `position`, `width`, `height` and `provider`.
- A block is inside a zone when its position is inside the zone's rectangle. This is not stored in the block.
- A block inside a zone of the other cloud can be saved. It produces the warning `wrong zone` in "Warnings".

### Palette

| Palette item | `data-kind` | Creates |
| --- | --- | --- |
| Zone | `zone` | `title: "Zone"`, no `provider`, as today |
| AWS zone | `zone-aws` | `title: "AWS"`, `provider: "aws"` |
| GCP zone | `zone-gcp` | `title: "GCP"`, `provider: "gcp"` |

- New zones measure 480 × 300. Titles can be edited, and editing a title doesn't change `provider`.
- Each Google Cloud block is a palette item with its kind as `data-kind`. Search matches its label, tech and description, and also `gcp` and `google cloud`.
- Each Google Cloud kind shows its own official Google Cloud icon in the palette and on the canvas.

## Google Cloud blocks

| Kind | Label | Category | Main Terraform type | Handoff |
| --- | --- | --- | --- | --- |
| `gcpApiGateway` | API Gateway | `entry` | `google_api_gateway_gateway` | config |
| `cloudLoadBalancing` | Cloud Load Balancing | `entry` | `google_compute_global_forwarding_rule` | none |
| `cloudRun` | Cloud Run | `compute` | `google_cloud_run_v2_service` | code |
| `cloudFunctions` | Cloud Functions | `compute` | `google_cloudfunctions2_function` | code |
| `firestore` | Firestore | `data` | `google_firestore_database` | config |
| `cloudSql` | Cloud SQL | `data` | `google_sql_database_instance` | config |
| `memorystore` | Memorystore | `data` | `google_redis_instance` | config |
| `cloudStorage` | Cloud Storage | `data` | `google_storage_bucket` | config |
| `pubsub` | Pub/Sub | `messaging` | `google_pubsub_topic` | config |
| `eventarc` | Eventarc | `messaging` | `google_eventarc_trigger` | config |
| `cloudScheduler` | Cloud Scheduler | `messaging` | `google_cloud_scheduler_job` | config |
| `workflows` | Workflows | `messaging` | `google_workflows_workflow` | config |
| `vertexAi` | Vertex AI | `ai` | `google_project_service` | config |

Secret Manager is not a block kind.

### Properties

Every property is optional. Unknown fields, wrong types and values out of range are refused as they are for AWS blocks. "Name" rules:

- **Slug N:** starts with a lowercase letter, then lowercase letters, digits or single hyphens, no trailing hyphen, up to N characters.
- When a name is empty, Bifrost derives `{project slug}-{id with hyphens}`, trimmed to the service limit. Trimmed names stay unique in the diagram and don't change between generations.

| Kind | Property | Type and limits | Default |
| --- | --- | --- | --- |
| `gcpApiGateway` | `gatewayName` | Slug 49 | derived |
| | `location` | `us-central1`, `us-east1`, `us-east4`, `us-west2`, `europe-west1`, `europe-west2`, `asia-northeast1`, `australia-southeast1` | `us-central1` |
| `cloudLoadBalancing` | `loadBalancerName` | Slug 40 | derived |
| | `domain` | Host name with at least one dot, lowercase, up to 253, no scheme, port, path or wildcard | none |
| `cloudRun` | `serviceName` | Slug 49 | derived |
| | `image` | 1 to 255 visible ASCII characters, no spaces | none, see "Starter code" |
| | `containerPort` | integer 1..65535 | `8080` |
| | `size` | vCPU/MiB: `1/512`, `1/1024`, `1/2048`, `2/2048`, `2/4096`, `4/4096`, `4/8192` | `1/512` |
| | `minInstances` | integer 0..10 | `0` |
| | `maxInstances` | integer 1..100, not below `minInstances` | `10` |
| | `publicAccess` | boolean | `false` |
| | `environment` | list of `{key, value}` | `[]` |
| `cloudFunctions` | `functionName` | Slug 63 | derived |
| | `runtime` | `nodejs24`, `nodejs22`, `python313`, `python312` | `nodejs24` |
| | `entryPoint` | `^[A-Za-z_][A-Za-z0-9_]{0,62}$` | `handler` |
| | `memoryMb` | integer 256..8192 | `512` |
| | `timeoutSeconds` | integer 1..3600 | `60` |
| | `maxInstances` | integer 1..100 | `10` |
| | `publicAccess` | boolean | `false` |
| | `environment` | list of `{key, value}` | `[]` |
| `firestore` | `databaseId` | Slug 63, at least 4 characters | derived |
| `cloudSql` | `instanceName` | Slug 80 | derived |
| | `engineVersion` | `17`, `16`, `15` | `17` |
| | `tier` | `db-f1-micro`, `db-g1-small`, `db-custom-1-3840`, `db-custom-2-7680` | `db-f1-micro` |
| | `storageGb` | integer 10..1000 | `10` |
| | `databaseName` | `^[A-Za-z][A-Za-z0-9_]{0,62}$` | `app` |
| | `userName` | Same as `databaseName`, not `postgres` and not starting with `cloudsql` | `app_user` |
| `memorystore` | `instanceName` | Slug 40 | derived |
| | `redisVersion` | `7.2`, `7.0`, `6.x` | `7.2` |
| | `tier` | `basic`, `standard` | `basic` |
| | `memorySizeGb` | integer 1..300 | `1` |
| `cloudStorage` | `bucketName` | 3 to 63 lowercase letters, digits or hyphens, starts and ends with a letter or digit, doesn't start with `goog` or contain `google` | derived, see "Bucket names" |
| | `storageClass` | `STANDARD`, `NEARLINE`, `COLDLINE` | `STANDARD` |
| | `versioning` | boolean | `false` |
| `pubsub` | `topicName` | 3 to 255 characters: starts with a letter, then letters, digits, `-` or `_`, doesn't start with `goog` | derived |
| | `ackDeadlineSeconds` | integer 10..600, for its push subscriptions | `60` |
| `eventarc` | `triggerName` | Slug 40 | derived |
| | `storageEvent` | `finalized`, `deleted`, `archived`, `metadataUpdated` | `finalized` |
| `cloudScheduler` | `jobName` | Slug 63 | derived |
| | `schedule` | Cron expression with 5 fields | `0 * * * *` |
| | `timeZone` | IANA name, up to 64 characters | `Etc/UTC` |
| `workflows` | `workflowName` | Slug 63 | derived |
| `vertexAi` | `model` | `^[a-z0-9][a-z0-9.@-]{0,127}$` | `gemini-3.8-flash` |
| | `location` | `global` or a Google Cloud region | `global` |

**Bucket names:**

- A `bucketName` written by the person is used exactly as written, with no prefix.
- With no `bucketName`, the name is `{Google Cloud project id}-{derived name}`. The derived name is trimmed to 32 characters. A project id has at most 30, so the result never exceeds 63.
- The files hold the prefix as a reference to `gcp_project`, never as the literal id.

`environment` keys follow the Lambda rules (start with a letter, letters, digits or underscores, no duplicates). These names are reserved: `PORT`, `K_SERVICE`, `K_REVISION`, `K_CONFIGURATION`, `FUNCTION_TARGET`, `FUNCTION_SIGNATURE_TYPE`, and any name starting with `X_GOOGLE_`.

## Connections

`checkConnection` is the only source of truth, so the canvas, the server and the MCP give the same answer and the same reason.

### Allowed wires that touch a Google Cloud block

| From | To | `kind` |
| --- | --- | --- |
| `gcpApiGateway` | `cloudRun`, `cloudFunctions` | `gatewayBackend` |
| `cloudLoadBalancing` | `cloudRun`, `cloudFunctions` | `balancerBackend` |
| `cloudRun`, `cloudFunctions` | `firestore`, `cloudSql`, `memorystore`, `cloudStorage`, `pubsub`, `workflows`, `vertexAi`, `externalService` | `access` |
| `pubsub` | `cloudRun`, `cloudFunctions` | `pubsubPush` |
| `pubsub`, `cloudStorage` | `eventarc` | `eventarcSource` |
| `eventarc` | `cloudRun`, `cloudFunctions`, `workflows` | `eventarcTarget` |
| `cloudScheduler` | `cloudRun`, `cloudFunctions`, `pubsub`, `workflows` | `schedulerTarget` |
| `workflows` | `cloudRun`, `cloudFunctions`, `pubsub`, `firestore`, `vertexAi` | `access` |

Every other wire that touches a Google Cloud block is refused, including compute to compute and any wire that starts at an `externalService`. AWS wires, and wires from AWS compute to `externalService`, keep their results and reasons.

One `externalService` can be wired from AWS compute and from Google Cloud compute at the same time.

### Reasons

The first row that applies gives the reason. `{From}` and `{To}` are block labels.

| Case | Reason |
| --- | --- |
| Same block | `A block can't connect to itself.` |
| Blocks of different clouds | `{From} is in {cloud of From} and {To} is in {cloud of To}. Blocks in different clouds can't be connected.` |
| `From` is a Google Cloud block that can start wires, `To` is a Google Cloud block or an `externalService` | `{From} can't connect to {To}. In Google Cloud it only connects to {labels From can reach}.` |
| `From` starts no wires, `To` or `From` is a Google Cloud block | `{From} doesn't call other services. Draw the arrow to it from {Google Cloud labels that can reach From}.` |

- An `externalService` belongs to no cloud, so the "different clouds" row never applies to it.
- A block "can start wires" when it appears in the "From" column of the allowed wires.
- Lists of labels are in the order of the "Google Cloud blocks" table with External service last, joined with commas and a final `or`.
- Clouds are named `AWS` and `Google Cloud`. For a wire with no AWS block, the reason never contains `AWS` or the label of an AWS-only service.

| Example | Reason |
| --- | --- |
| Cloud Run to Lambda | `Cloud Run is in Google Cloud and Lambda is in AWS. Blocks in different clouds can't be connected.` |
| Eventarc to an external service | `Eventarc can't connect to External service. In Google Cloud it only connects to Cloud Run, Cloud Functions or Workflows.` |
| External service to Cloud Run | `External service doesn't call other services. Draw the arrow to it from Cloud Run or Cloud Functions.` |

## Generated Terraform

### Files and providers

| Clouds of the diagram | Providers declared | Variables |
| --- | --- | --- |
| `aws` or empty | As today | As today |
| `gcp` | `hashicorp/google` `~> 8.0` | `project`, `gcp_project`, `gcp_region` |
| both | Both | All of the above |

- AWS-only diagrams, including existing projects, generate byte-for-byte the same files as before.
- A Google-only diagram has no `aws` provider, `aws_*` resource or data source, and no `aws_region` variable. An AWS-only diagram has no `google*` equivalent.
- Helper providers such as `archive` and `random` are declared only when used. No other cloud provider is declared.
- `gcp_project` is a string with no default. `gcp_region` is a string with default `us-central1`. The Google Cloud project id is never written in the files.
- The output passes `terraform validate` for each block alone and for each allowed wire alone.
- Resources that accept labels carry `managed-by = "bifrost"` and `project = {project slug}`. The files that a run executes add the project id, as "Orphans" says.
- Every resource can be destroyed by Terraform without manual steps: deletion protection is off, buckets use `force_destroy`, and Firestore uses the `DELETE` deletion policy.

### Service accounts

| Block | Own `google_service_account` |
| --- | --- |
| `cloudRun`, `cloudFunctions`, `workflows`, `gcpApiGateway`, `eventarc`, `cloudScheduler` | Always |
| `pubsub` | Only while it is wired to Cloud Run or Cloud Functions |
| All others | Never. They don't call other services with an identity |

- Two blocks never share a service account. `account_id` has 6 to 30 characters and is unique in the diagram.
- Building starter code uses one extra account per diagram, whose id ends in `-build`. It has only `roles/logging.logWriter`, `roles/artifactregistry.writer` and `roles/storage.objectViewer`, and no block runs as it.
- No service account key is ever created.
- No binding uses `roles/owner`, `roles/editor` or the default compute service account.
- Bindings are always additive (`*_iam_member`), never `*_iam_policy` or `*_iam_binding`.

### Permission of each wire

The member is the service account of the wire's source, except where noted. An account with no wires has no role. Adding or removing a wire adds or removes only its row, and two wires never widen each other.

| Wire | Role | Scope |
| --- | --- | --- |
| to `cloudRun`, `cloudFunctions` (except from the balancer) | `roles/run.invoker` | The target service |
| `cloudLoadBalancing` to compute | `roles/run.invoker` for `allUsers` | The target service, whose ingress becomes internal plus load balancer |
| to `firestore` | `roles/datastore.user` | Project, with a condition on that database |
| to `cloudSql` | `roles/cloudsql.client` | Project, with a condition on that instance |
| | `roles/secretmanager.secretAccessor` | The secret with that database's password |
| to `memorystore` | `roles/secretmanager.secretAccessor` | The secret with that instance's AUTH string |
| to `cloudStorage` | `roles/storage.objectUser` | The bucket |
| to `pubsub` | `roles/pubsub.publisher` | The topic |
| to `workflows` | `roles/workflows.invoker` | Project |
| to `vertexAi` | `roles/aiplatform.user` | Project |
| to `externalService` | `roles/secretmanager.secretAccessor` | The secret with that key |
| `cloudStorage` to `eventarc` | `roles/eventarc.eventReceiver` for the Eventarc account | Project |
| | `roles/pubsub.publisher` for the Cloud Storage service agent | Project |

- The load balancer can't sign requests, so its wire is the only one that opens a service to `allUsers`.
- `publicAccess: true` also grants `roles/run.invoker` to `allUsers` on that service. With `false` and no balancer wire, no `allUsers` binding exists.
- Two wires from the same source that need the same project role without a condition produce one binding, which is removed with the last of them.

### Behavior of each wire

- **API Gateway access:** the gateway is a public entry. Anyone with its URL can call it, with no key or login, and the generated document declares no security. The services behind it stay private and accept only the gateway's service account. The block's description in the palette and in `get_catalog` says that the URL is public.
- **API Gateway routes:** Bifrost generates an OpenAPI 2.0 document. One target receives every path. With several targets, each one receives `/{id with hyphens}` and everything under it.
- **Cloud Load Balancing:** HTTPS on port 443 with a Google-managed certificate for `domain`. One target receives every path. With several targets, the oldest wire receives every path not claimed by the others, and each other one receives `/{id with hyphens}` and everything under it.
- **Pub/Sub to compute:** one push subscription per wire, authenticated with an OIDC token.
- **Eventarc:** one trigger per pair of source and target. Pub/Sub sources use the message published event, and Cloud Storage sources use the event in `storageEvent`.
- **Cloud Scheduler:** one job per wire. It calls compute with an OIDC token, and Pub/Sub and Workflows through their Google API.
- **Workflows:** the generated definition is valid and runs with or without wires.
- **Cloud SQL:** no authorized networks. Compute connects through the Cloud SQL connector. The password is generated by Bifrost, outside Terraform. See "Cloud SQL password".
- **Memorystore:** AUTH is on and it uses the project's `default` network. Compute gets access to that network only while it is wired to a Memorystore block.

### Environment variables

Each `access` wire from compute adds these. `{P}` is the target id in uppercase. A Workflows source gets the same names, except in the Cloud SQL, Memorystore and external service rows, which it can't reach.

| Target | Variables |
| --- | --- |
| `firestore` | `{P}_DATABASE` |
| `cloudSql` | `{P}_CONNECTION_NAME`, `{P}_DATABASE`, `{P}_USER`, `{P}_PASSWORD_SECRET_NAME` |
| `memorystore` | `{P}_HOST`, `{P}_PORT`, `{P}_AUTH_SECRET_NAME` |
| `cloudStorage` | `{P}_BUCKET` |
| `pubsub` | `{P}_TOPIC` |
| `workflows` | `{P}_WORKFLOW` |
| `vertexAi` | `{P}_MODEL`, `{P}_LOCATION` |
| `cloudRun`, `cloudFunctions` (from Workflows) | `{P}_URL` |
| `externalService` | `{P}_SECRET_NAME`, and `{P}_BASE_URL` when it has a URL |

`*_SECRET_NAME` is the full name `projects/…/secrets/…`. The secret's value is never an environment variable.

### Google APIs

APIs are enabled with `google_project_service` and `disable_on_destroy = false`, so destroying never turns off an API of the project. Resources wait for the APIs they need.

| Present in the diagram | APIs (`.googleapis.com`) |
| --- | --- |
| Any service account | `iam` |
| Any project-level role | `cloudresourcemanager` |
| `cloudRun` | `run` |
| `cloudFunctions` | `cloudfunctions`, `run` |
| Compute built from starter code | `cloudbuild`, `artifactregistry`, `storage` |
| `gcpApiGateway` | `apigateway`, `servicemanagement`, `servicecontrol` |
| `cloudLoadBalancing` | `compute` |
| `firestore` | `firestore` |
| `cloudSql` | `sqladmin`, `secretmanager` |
| `memorystore` | `redis`, `compute`, `secretmanager` |
| `cloudStorage` | `storage` |
| `pubsub` | `pubsub` |
| `eventarc` | `eventarc`, `pubsub` |
| `cloudScheduler` | `cloudscheduler` |
| `workflows` | `workflows`, `workflowexecutions` |
| `vertexAi` | `aiplatform` |
| `externalService` in `gcp` | `secretmanager` |

An API that no block needs is not enabled.

### Outputs

Names are `{id}_{suffix}`.

| Block | Suffixes |
| --- | --- |
| `cloudRun`, `cloudFunctions`, `gcpApiGateway` | `url` |
| `cloudLoadBalancing` | `url` (only with a domain), `ip_address` |
| `firestore` | `database` |
| `cloudSql` | `connection_name`, `password_secret_name` |
| `memorystore` | `host` |
| `cloudStorage` | `bucket` |
| `pubsub` | `topic` |
| `workflows` | `workflow` |
| `externalService` in `gcp` | `secret_name` |
| `externalService` in `aws` | `secret_arn`, as today |

### Warnings

They use the existing `TerraformWarning` shape, with the block in `nodeIds`. `{Block}` is `{label} "{name}"`.

| Case | Message | `blocksDeploy` |
| --- | --- | --- |
| Refused wire | `{From block} -> {To block}: {reason}` | `true` |
| Balancer with no `domain` | `{Block}: add a domain. Google needs it to issue the HTTPS certificate.` | `true` |
| Gateway or balancer with no target | `{Block}: connect it to Cloud Run or Cloud Functions so it can receive traffic.` | `false` |
| Eventarc with no source | `{Block}: connect a Pub/Sub or Cloud Storage block to it, or it won't receive events.` | `false` |
| Eventarc with no target | `{Block}: connect it to Cloud Run, Cloud Functions or Workflows, or its events go nowhere.` | `false` |
| Scheduler with no target | `{Block}: connect it to the service it should call. No job is created until then.` | `false` |
| Block that is not in use, see below | `{Block}: no block uses it yet, so nothing is granted.` | `false` |
| Any Memorystore | `{Block}: it uses the network named default, which must exist in the Google Cloud project.` | `false` |
| Block in a zone of the other cloud (`wrong zone`) | `{Block} is a {cloud} block inside the {other cloud} zone "{title}".` | `false` |

- A block with a non-blocking warning can be deployed. Parts that need the missing wire are not generated.
- **Not in use:** a `firestore`, `cloudSql`, `memorystore`, `cloudStorage`, `pubsub`, `workflows` or `vertexAi` block, or an `externalService` in `gcp`, with no accepted wire of any kind in either direction. A Pub/Sub that only sends to Cloud Run, a Cloud Storage that only feeds Eventarc and a Workflows that only Cloud Scheduler calls are in use, so they don't get this warning. For AWS-only diagrams the existing text stays.
- **`wrong zone`:** appears when the block is inside at least one zone of the other cloud and inside no zone of its own cloud. A block inside a zone of each cloud gets no warning. There is at most one per block, with the title of the first such zone in `zones`. Zones without `provider` don't count, and `externalService` never gets it.
- **Order of the blocking warnings:** first the refused wires, in the order of the diagram's `edges`, then the balancers with no `domain`, in the order of its `nodes`.

## External services

In `gcp`, each `externalService` creates one `google_secret_manager_secret` with no version in Terraform. If it belongs to both clouds, it also creates the AWS secret, and one saved key fills both.

- The secret id is `secretName`, or the derived name. In `gcp`, characters outside `A-Z a-z 0-9 _ -` become `-` and the id is trimmed to 255. The rules of the property don't change.
- The deploy writes the saved key as a new secret version after `apply`, in the `keys` step. The value travels by standard input, never in arguments.
- The key doesn't appear in the Terraform files, plan, state, outputs, logs, error messages or published repo.
- Destroying removes the secret and its versions. The key saved in the app stays.

## Cloud SQL password

Bifrost generates the password and sets it after `apply`, in the `keys` step. The person never types or saves it, and no saved key is needed to deploy a Cloud SQL block.

### In Terraform

Each `cloudSql` block generates these resources, and no others of its own:

| Resource | Content |
| --- | --- |
| `google_sql_database_instance.{id}` | As before |
| `google_sql_database.{id}` | As before |
| `google_secret_manager_secret.{id}__password` | As before, with the same secret id. It has no version in Terraform |

- It generates no `google_sql_user`, `random_password` or `google_secret_manager_secret_version`, and no `password`, `password_wo` or `secret_data` argument. The `keys` step creates the database user.
- `{P}_USER` is the `userName` of the block. The other three variables, their names and the permissions of the wire don't change.
- The output `{id}_password_secret_name` is the full name `projects/…/secrets/…`, never the password.
- Memorystore keeps its own `google_secret_manager_secret_version`.
- The handoff document of the block says that Terraform creates neither the user nor the password, and that a Bifrost deploy does. For a team that applies the published repo without Bifrost, it lists these steps, after `terraform apply` and in this order:
  1. Generate a password and add it as a new version of the secret, shown by its secret id.
  2. Create the user `userName` in the instance with that same password, or change its password if it exists.
  3. Restart the code that uses the database.
  - It also says never to put the password in Terraform, in the repo or in command arguments.

### In the `keys` step

For each `cloudSql` block, in the order of the diagram's `nodes`:

1. **Get the password:** if the latest version of the secret is enabled, its value is used. If there is no version, or the latest one is disabled or destroyed, Bifrost generates a new password and stores it as a new version.
2. **Set the user:** the user `userName` of that instance gets that password. It is created if it doesn't exist. The step waits until Google confirms the change, for 2 minutes at most per block.

| Rule | Detail |
| --- | --- |
| Format | 32 random characters, `A-Z a-z 0-9`, from a cryptographic source |
| One per block | Each block has its own password, secret and user |
| Deploying again | Keeps the same password and adds no secret version. It is set on the user again, so both always match |
| Changing `userName` | The new user gets the password of the secret. The previous user stays in the database |
| Failures | If step 1 fails, the user is not touched. If step 2 fails, the next deploy uses the password already stored |
| Waiting too long | Reading or storing the secret fails after 30 seconds without an answer, and setting the user after 2 minutes without confirmation. Google may still finish the change later, which is harmless because the next deploy sets the password stored in the secret |
| Cancelling | Allowed at any point. What Google already received is not undone, and the rest is not attempted. The next deploy completes it with the stored password, or a new one if none was stored |

After a successful deploy, the latest version of the secret is the password the user accepts.

### Where it never appears

- The Terraform files, the saved plan, the state and its backup.
- Logs, `run.json`, `deployment.json`, outputs, API and MCP responses, error messages and the published repo.
- Command arguments and environment variables. It travels only by standard input or output, or in the body of an HTTPS request or response.

Bifrost keeps no copy on the computer.

### Projects deployed by an earlier version

In those projects the password is in the state. The next deploy moves them, with no action from the person:

- The plan deletes `google_sql_user.{id}`, `random_password.{id}__password` and `google_secret_manager_secret_version.{id}__password`. It doesn't delete or replace the instance, the database or the secret.
- The user leaves the state but is not deleted from the database, so it keeps what it owns.
- The old version of the secret is destroyed, so the `keys` step generates a **new** password. The old one stops working.
- The app can't open new connections between `apply` and the moment its user gets the new password. If the `keys` step fails or is cancelled before that, this lasts until a deploy completes it.
- **Code already running:** Bifrost doesn't restart or redeploy it. The environment variables don't change, so code that reads the secret each time it opens a connection connects again on its own. Code that keeps the password in memory needs a restart. The handoff document recommends reading the secret again when the database rejects the password.
- **"The app can still connect"** means that, after the deploy, code that reads the secret named in `{P}_PASSWORD_SECRET_NAME` connects with `{P}_USER` and that value.
- **Notice:** the plan log tells the person before `apply`. The line is in [api.md](api.md).

**Cleaning the old copies:** this is the last thing a run does, in a deploy or a destroy, after `apply` succeeded or was skipped. It belongs to the `keys` step, after every key and password was attempted, or to the `outputs` step when the run has no `keys` step. It also happens if storing a key or setting a password failed, so neither problem stops the other. If the state holds no Cloud SQL password:

- It deletes `deploy/terraform.tfstate.backup` if that file holds one.
- It deletes the `plan.tfplan` of every run of the project that was planned from a state that held one, including the current run. The rest of each run's folder stays.

A state, backup or plan "holds a Cloud SQL password" when it has any of these: a `random_password.{id}__password`, a `google_sql_user` with a password or a `google_secret_manager_secret_version.{id}__password` that belongs to a Cloud SQL block. A Memorystore version doesn't count.

The file's own content decides it, not the current diagram. A Cloud SQL block that was removed from the diagram counts too: the deploy that deletes its resources also cleans its copies, even if no Cloud SQL block is left.

- If a file can't be deleted, the others are still attempted. The run ends as `failed`, in the step that was cleaning, with `Could not delete an old copy of the Cloud SQL password: {paths}.`
  - `{paths}` lists every file that could not be deleted, relative to the project folder and separated by `, `. The backup goes first and then the plans, from the oldest run to the newest.
  - The passwords already set stay valid, so the app can connect. The next run tries to delete the files again.
- A file that no longer exists counts as deleted.
- If `apply` or reading the outputs fails, or the run is cancelled before cleaning, nothing is deleted. The next run that gets that far cleans it.
- Until the migration is applied, its saved plan still holds the old password, because a plan includes the previous state.
- Copies in `.bifrost-backups` or made by other programs are not touched. They hold only the old password.

### Destroy

A destroy has no `keys` step. Deleting the instance deletes its user, and deleting the secret deletes all its versions, including the ones Bifrost added. It also works on a project deployed by an earlier version.

## Starter code

- `cloudFunctions` and `cloudRun` blocks get a starter under `code/`, like Lambda and Fargate. It answers any HTTP request with status 200, and the names of its environment variables appear in its docs.
- The Cloud Functions starter exports `entryPoint` in the language of `runtime`. The Cloud Run starter is a Node.js server that listens on `PORT`.
- A Cloud Run block with no `image` deploys the code in its folder, built by Google during `apply`. Docker is not needed on the computer. With `image`, that image is deployed and the folder is not used.
- **What the build uses:** one source bucket and one Artifact Registry repository per diagram, declared in Terraform and only present while a block is built from its folder. Cloud Run and Cloud Functions images go to that repository. Build logs go to Cloud Logging only. The build never makes Google create its default `{project}_cloudbuild` bucket or `gcf-artifacts` repository.
- **What destroy does with it:** it deletes that bucket and that repository with all their sources and images.
- **What stays:** the `gcf-v2-sources-*` bucket that Google creates by itself for all the functions of a project and region, and the build history and logs. Bifrost didn't create them and other functions of the project may use them, so it never tracks or deletes them.
- A file changes only while its hash equals the starter Bifrost wrote. Files edited by an engineer are never overwritten, also when properties or wires change.

## Deploy records

New fields in `DeploySettings`, `DeployRun` and `Deployment`. Fields not listed keep their meaning.

| Record | Field | Type | Meaning |
| --- | --- | --- | --- |
| `DeploySettings` | `gcp` | `{project, region}` or `null` | Google Cloud target, `null` until a person chooses it |
| `DeployRun` | `clouds` | list of `aws`, `gcp` | Targets of the run, `aws` first |
| `DeployRun` | `gcp` | `{account, project, region}` or `null` | Confirmed Google target |
| `Deployment` | `gcp` | `{account, project, region}` or `null` | Where its Google resources are |
| `ProjectCloudResponse` | `gcp` | `{project, region}` or `null` | Same, for the project list |
| `DeployRun` | `adoption` | `RunAdoption` or `null` | Existing resources the run tried to adopt. See "Adoption" |
| `DeployStatusResponse` | `sync` | `DeploySync` | Cloud state. See "Cloud state" |
| `ProjectSummaryResponse` | `sync` | `ProjectSync` | Same, for the project list |
| `DeployStatusResponse`, `ProjectSummaryResponse` | `stack` | `ProjectStack` | Whether the project is deployed, and what is missing. See "Project state" |

- `gcp.account` is the email of the signed-in Google account.
- When AWS is not a target, `account`, `arn`, `profile` and `region` are empty strings in a run or deployment, and `null` in `ProjectCloudResponse`.
- Records written before this feature are read with `gcp: null` and `clouds: ["aws"]`.
- `gcp` of a deployment is kept while any Google resource is tracked and becomes `null` when none is left. The AWS fields of a deployment follow the same rule in reverse.
- No record holds a token, key or path to a credentials file.

### What a run did to each block

This is only a highlight of the last run. The state of a block is in "Cloud state". The highlight comes from the entries of `run.plan.resources` that list it in `nodeIds`, with the same rule in both clouds. The first row that applies wins:

| Its resources | Highlight |
| --- | --- |
| Any `failed` | `failed` |
| Any `running` | `running` |
| Any `pending` | `pending` |
| All `done` | `done` |
| None in the plan | None. The block keeps its cloud state |

- Every Google Cloud block owns at least one resource. For `vertexAi` it is the `google_project_service` of `aiplatform`, which lists every Vertex AI block in `nodeIds`, so they share its highlight.
- The build bucket and repository list every block built from its folder.
- The other APIs and the build service account belong to no block. If one fails, it shows under `Project`.
- When the run ends as `failed` or `cancelled`, resources that were never started stay `pending`, which means "not created". They are not in `deployment.resources`.

### Targets of a run

| Run | Targets |
| --- | --- |
| Deploy | Clouds of the diagram, plus the clouds with tracked resources. `["aws"]` if both are empty |
| Destroy | Clouds with tracked resources |

A tracked resource is in `aws` if its type starts with `aws_`, and in `gcp` if it starts with `google_`. Other types don't add a target.
A run declares the provider of each of its targets, even if the diagram no longer has blocks of that cloud, so leftover resources can be deleted.

## Google Cloud billing

Whether the chosen Google Cloud project has active billing. It is asked when needed and never saved in a record.

| Type | Field | Values |
| --- | --- | --- |
| `GcpBillingResponse` | `project` | Google Cloud project id |
| `GcpBillingResponse` | `billing` | `GcpBilling`, which is `active`, `missing` or `unchecked` |

It comes from `GET https://cloudbilling.googleapis.com/v1/projects/{project}/billingInfo`, with the same login as the identity check. The first row that applies wins:

| Google's answer | `billing` |
| --- | --- |
| 200 with `billingEnabled: true` | `active` |
| 200 with `billingEnabled: false`, with or without a linked account. A linked account that is closed also gives this | `missing` |
| 200 without `billingEnabled`, and `projectId` is the project asked for. Google can omit a field that is `false` | `missing` |
| Anything else: another status, such as 401, 403, 404, 429 or 5xx, a body that is not the expected one, no connection, or no answer in 15 seconds | `unchecked` |
| Google could not be asked, because `gcloud` can't be run or there is no valid login | `unchecked` |

- `missing` needs a 200 from Google. A failure is never read as missing billing.
- If Google answers 403 with the reason `SERVICE_DISABLED`, Bifrost asks once more with the header `x-goog-user-project: {project}`, and that second answer decides. Bifrost never enables the Cloud Billing API for this.

## Project state

Whether the last run that touched the cloud finished its work. The status bar, the project list and `get_deploy_status` all read it from `stack`. Texts are in [api.md](api.md). It is not the "Cloud state", which says what a check found, and neither one changes the other.

### Terms

| Term | Meaning |
| --- | --- |
| Recorded resources | The managed resources in the Terraform state file of the project. If that file doesn't exist or can't be read, the ones in `deployment.resources`. With `BIFROST_SIMULATED_CLOUD=1` the file is `deploy/simulated-state.json` |
| Touched the cloud | Said of a run that meets at least one condition of the next table |
| Deciding run | The newest kept run that touched the cloud and is not `running`, of either kind |
| Unreadable run | A folder of `deploy/runs` whose `run.json` exists but is not a valid run. A folder without `run.json` is not one, because the run never started, and it is ignored |

The recorded resources go down as a destroy deletes them. With 13 resources and 1 that could not be deleted, the count is 1 everywhere, not 13.

| A run touched the cloud when | Example |
| --- | --- |
| Its `apply` step started | Any result. It includes a run whose adoption was discarded or waits in `review` |
| Its `keys` step started | A deploy without changes in the plan that fails storing keys |
| It ended as `succeeded` | A deploy without changes in the plan |
| It was saved without steps by an older version, ended as `failed` or `cancelled`, and has a plan | It can't be known how far it got |

- A step that is `skipped` didn't start.
- Any other run didn't touch the cloud, so it never changes the state. Examples are a run that fails or is cancelled before `apply`, one discarded in its first review, and one without changes in the plan that stops in `outputs`.
- A run saved as `running` that the server is not executing counts as `failed`, also in `lastRun` of the project list and before anybody opens the project.

### State

The first row that applies wins:

| Condition | `state` |
| --- | --- |
| `busy` of the deploy status is `true`, and the last run is not in `review` | `in_progress` |
| There are no recorded resources | `not_deployed` |
| There is an unreadable run newer than the deciding run, or there is one and no deciding run | `partially_deployed` |
| The deciding run is a `deploy` that ended as `succeeded` | `deployed` |
| Any other case | `partially_deployed` |

- `in_progress` only stands in for the other three while a run is in progress. When it ends, the state is calculated again.
- The diagram, its later edits, the settings and the cloud check never change the state.
- Reading it uses only files of the project. It never runs Terraform or a cloud CLI, and never contacts a cloud.
- A run that waits for approval is not in progress, in AWS and in Google Cloud alike, even where `busy` is `true`. The wait is shown apart, as `{last run}` in [api.md](api.md). Once approved, the run is in progress again.

| Waiting for approval | `state` |
| --- | --- |
| First review of a run | The one the project had before the run |
| Review of an adoption, with recorded resources | `partially_deployed`, with the unfinished entries of the new plan as missing |
| Review of an adoption, without recorded resources | `not_deployed` |

### What is missing

Only a `partially_deployed` project has something missing. The first row that applies wins:

| Deciding run | `missing` |
| --- | --- |
| The state comes from an unreadable run, there is no deciding run, or it is a `destroy` that ended as `succeeded` | `known: false`, with both lists empty |
| It has entries in `run.plan.resources` with a `status` other than `done`, and either some entry of the plan has a `status` or `run.adoption` is not `null` | `resources` has the entries that are not `done`. `steps` is empty |
| All its entries are `done` or its plan has no changes, and some of its `apply`, `outputs` and `keys` steps didn't end as `succeeded` | `steps` has those steps, in that order. `resources` is empty. If the plan has no changes, `apply` doesn't count |
| Any other case, such as an old run without steps or without the status of its resources | `known: false`, with both lists empty |

- An entry with `status` `null` is unfinished, such as those of an adoption plan that was never approved.
- Steps filled in when reading a run saved without them don't count as steps.
- In a destroy, `resources` is what is left to delete.
- In every other state `missing` is `known: true` with both lists empty.

### Types

| Record | Field | Type | Meaning |
| --- | --- | --- | --- |
| `ProjectStack` | `state` | `deployed`, `partially_deployed`, `not_deployed` or `in_progress` | State of the project |
| `ProjectStack` | `resources` | number | Recorded resources. `cloud.resources` in the project list has the same value |
| `ProjectStack` | `run` | `{id, kind, status}` or `null` | The deciding run, or the current one while `in_progress`. `null` if there is none, or if the state comes from an unreadable run |
| `ProjectStack` | `missing` | `MissingWork` | Never `null` |
| `MissingWork` | `known` | boolean | `false` when the records can't tell what is missing |
| `MissingWork` | `resources` | list of `MissingResource` | Sorted by `address` |
| `MissingWork` | `steps` | list of `apply`, `outputs`, `keys` | Steps that didn't finish |
| `MissingResource` | `address`, `type` | string | Terraform address and type |
| `MissingResource` | `action` | `create`, `update`, `delete`, `replace` or `adopt` | What was left to do |
| `MissingResource` | `blocks` | list of `{nodeId, name}` | Its blocks that are still in the saved diagram, in the order of `nodes`. Empty if there is none, as in a resource of a wire |

`name` is the current name of the block, or the label of its kind when it has no name.

### Kept runs

- Bifrost keeps the 8 newest runs and also the deciding run, however old it is. It also keeps the newest unreadable run if it is newer than the deciding run. So the state and what is missing stay the same after any number of runs that don't touch the cloud.
- The state has no file of its own. It is calculated from the kept runs, `Deployment` and the state file, so it is the same after a restart and works for projects deployed before this feature.
- If the deciding run of a project with resources was already deleted, the project is `partially_deployed` with `known: false`. The next deploy that succeeds makes it `deployed`.
- A run or state file that can't be read never makes the project list or the deploy status fail. `run`, `lastRun` and the run history skip an unreadable run, as today.
- An unreadable run may be the one that stopped halfway, so it never leaves an older success as the state. The project is `partially_deployed` with `known: false` until a newer run touches the cloud.

### Runs of older versions

A `run.json` of an older version can differ from a current one in these ways. The file is not rewritten when it is read.

| Difference | How it is read |
| --- | --- |
| No `steps` | See "Terms" and "What is missing" |
| No `status` in the entries of `plan.resources` | As `null` |
| `status` is `applied` | `succeeded` |
| `status` is `planned` | `discarded` |
| `status` is `planning` or `applying` | `running`, so it counts as `failed` |
| No `outputs`, `clouds`, `gcp` or `adoption` | As an empty list, `["aws"]`, `null` and `null` |

## Adoption

What a deploy does when the cloud says that a resource already exists. Bifrost brings the resource into the Terraform state only if it proves that it created it for this same project. Messages, log lines and screen texts are in [api.md](api.md).

### When it starts

All of this must be true. Otherwise there is no adoption, `run.adoption` stays `null` and the run fails as before.

1. The run is a `deploy`, its `apply` failed and nobody asked to cancel it.
2. This run didn't start an adoption before.
3. The failed `apply` gave at least one error, and every one of its errors is a conflict.

**Conflict:** an error that meets both conditions:

- Its summary or detail contains `already exist`, `alreadyexist` or `alreadyownedbyyou`, in upper or lower case. This covers `EntityAlreadyExists`, `Function already exist`, `Table already exists`, `Error 409 … already exists`, `BucketAlreadyExists` and `BucketAlreadyOwnedByYou`.
- It gives the address of a resource that the plan creates or replaces, and that address is not in the state after the failed `apply`.

Any other error, including one without an address, is another failure. Several errors of the same address count as one conflict.

### Types it can adopt

This list is exact. Any other type is rejected with `unsupported_type`, without reading the cloud.

| Terraform type | `{type label}` | Cloud name | Where it is read |
| --- | --- | --- | --- |
| `google_api_gateway_api` | `API Gateway API` | `api_id` | The Google Cloud project of the run, location `global` |
| `aws_iam_role` | `IAM role` | `name` | The AWS account of the run |
| `aws_lambda_function` | `Lambda function` | `function_name` | The AWS account and region of the run |
| `aws_dynamodb_table` | `DynamoDB table` | `name` | The AWS account and region of the run |

The cloud name is the one that the files of this run generate for the address, never one taken from the error text.

**S3 buckets:** `aws_s3_bucket` is not in the list, even if the bucket has the tags of this project. Only a bucket with a `bucketName` written by the person can conflict, and its `name` in the adoption is that `bucketName`. Without it the name ends in a generated part and never conflicts.

### Proof

Bifrost reads the real tags or labels of each conflicting resource and applies this table. The first row that applies wins. `managed`, `id` and `slug` are the tags `ManagedBy`, `BifrostProjectId` and `Project` in AWS, and the labels `managed-by`, `bifrost-project-id` and `project` in Google Cloud. Values are compared exactly.

| Case | Result |
| --- | --- |
| The type is not in the list | `unsupported_type` |
| The state already has that resource at another address, or two conflicts have the same type and cloud name | `already_tracked` |
| The cloud answers that it doesn't exist | `not_found` |
| The tags can't be read, or there is no answer in 30 seconds | `unreadable` |
| `managed` exists and is not `bifrost` | `other_tool` |
| `managed` doesn't exist, or there are no tags | `not_proven` |
| `id` is the id of this project | Adoptable, whatever its `slug` and even if no earlier run is kept |
| `id` exists and is any other value | `other_project` |
| `slug` exists and is not the slug of this project | `other_project` |
| `slug` doesn't exist | `not_proven` |
| `slug` is the one of this project, and an earlier run proves the creation | Adoptable |
| `slug` is the one of this project, and no earlier run proves it | `not_proven` |

**An earlier run proves the creation** when one run that is still kept meets all of this:

- It is another run of this project, of kind `deploy`, that ended as `failed` or `cancelled`. A run interrupted because the server closed is `failed`.
- It had the same target. In AWS, the same account and region. In Google Cloud, the same project and region.
- Its files generate a resource with the same type and cloud name, and its plan creates or replaces it.
- It tried to create it and didn't finish, so its entry in `run.plan.resources` is `failed` or `running`. `pending` means that it never tried.
- None of its errors is an "already exists" error for that address, or one without an address.

If one run doesn't prove it, the others are still looked at. An earlier run never changes the result of any other row.

### All or nothing

- Every conflict is checked, even after one is rejected.
- If any is rejected, none is adopted. There is no new plan and the run ends as `failed`.
- Reading tags never changes the cloud, the state or the tags.

### New plan and retry

1. If every conflict is adoptable, Bifrost makes a new plan that adopts exactly those resources and does whatever is left of the deploy.
2. The new plan is safe only if it adopts all of them and deletes and replaces nothing, in any resource of the project. If it isn't safe, it is not applied, nothing is adopted and the reason is `unsafe_plan`.
3. In a project with plan review, the run waits in `review`. After the approval the proof is checked again, and if a resource is no longer adoptable the plan is not applied and the adoption ends as `rejected`.
4. The new plan is applied, once. Adopting may update properties of the resource to match the diagram, including its tags, so an older resource gets the project id. A plan that only adopts is applied too, even if it changes nothing else.
5. If the retry fails for any reason, also another conflict, the run ends as `failed`. A later deploy is a new run and can adopt again.

- Until step 4 nothing is adopted, and the state only has what the first `apply` left.
- An `apply` that fails or is cancelled can leave part of its work done. A resource counts as adopted if it is in the state when the run ends. It stays tracked, like any resource created by a failed run.
- After an adoption the resource is a tracked resource like any other. It appears in `deployment.resources`, it is not an orphan, the next deploy finds no conflict and destroy removes it.

**Generated files:** what Bifrost writes to adopt lives only in `deploy/runs/{runId}` of that run. It is never in `code/`, in `GET /api/projects/{id}/terraform`, in `get_terraform`, in the published repo or in the folder of another run.

### Types

| Record | Field | Type | Meaning |
| --- | --- | --- | --- |
| `DeployRun` | `adoption` | `RunAdoption` or `null` | `null` when no adoption started. Runs written before this feature are read with `null` |
| `RunAdoption` | `status` | see below | Where the adoption is |
| `RunAdoption` | `message` | string | Text for the person, from "Adoption" in [api.md](api.md) |
| `RunAdoption` | `resources` | list of `AdoptedResource` | Every conflict of the first `apply`, sorted by `address` |
| `AdoptedResource` | `address`, `type` | string | Terraform address and type |
| `AdoptedResource` | `cloud` | `aws` or `gcp` | Its cloud |
| `AdoptedResource` | `name` | string or `null` | Cloud name. `null` if the files don't tell it, which only happens in unsupported types |
| `AdoptedResource` | `nodeIds` | list of string | Its blocks, as in the plan |
| `AdoptedResource` | `outcome` | `pending`, `adopted` or `not_adopted` | `pending` only while the adoption is open |
| `AdoptedResource` | `reason` | code or `null` | One of `unsupported_type`, `already_tracked`, `not_found`, `unreadable`, `other_tool`, `other_project`, `not_proven`, `unsafe_plan`. `null` if this resource didn't block the adoption |
| `PlannedResource` | `action` | gains `adopt` | It enters the state, and its properties are updated if they differ |
| `PlanSummary` | `adopt` | number, optional | Entries with `adopt`. Absent when there are none |

| `status` | Meaning | `run.status` |
| --- | --- | --- |
| `checking` | Reading the proof, also after the approval, or making the new plan | `running` |
| `waiting` | The new plan waits for approval | `review` |
| `adopting` | Applying the new plan | `running` |
| `adopted` | The `apply` of the retry succeeded and every resource was adopted | Any that follows. A later failure in `outputs` or `keys` doesn't change it |
| `rejected` | A resource couldn't be adopted, or the plan was not safe | `failed` |
| `failed` | The new plan couldn't be made, the retry failed, or the server closed while `checking` or `adopting` | `failed` |
| `cancelled` | The person cancelled while `checking` or `adopting` | `cancelled` |
| `discarded` | The person discarded the new plan, or started another run instead | `discarded` |

- With `unsafe_plan`, every resource has that reason.
- `adoption` is saved with the run, so it is the same after a reload or a restart.
- It never holds tag values, credentials, tokens or Terraform output.

**`run.plan` in a retry:** it changes only when the new plan is safe. It then has the entries that the first `apply` finished, still `done`, followed by those of the new plan. If an address is in both, only the new one stays. `add`, `change`, `destroy` and `adopt` count all its entries, and a resource with `adopt` counts only there. If there is no safe new plan, `run.plan` stays as the first `apply` left it.

## Cloud state

What really exists in the cloud for each block, found by a check that only reads. Endpoints and texts are in [api.md](api.md).

### Terms

| Term | Meaning |
| --- | --- |
| Tracked resource | A managed resource in the Terraform state of the project. Data sources don't count |
| Started a deploy | The project had a run of kind `deploy` at some time, whatever its result and even if Bifrost already deleted that run. See "Deploy record" |
| Declared resource | A managed resource in the files of the last deploy that reached `apply`. After a successful destroy there are none, until another deploy reaches `apply`. See "Deploy record" |
| Orphan | A resource that meets every condition in "Orphans" |
| Resources of a block | Those with the block in `nodeIds`. If the block generates no resource of its own, such as Textract or Bedrock, those of its wires |
| Checked clouds | Clouds with tracked resources, plus every cloud that was a target of a `deploy` run at some time, even if that run was deleted. A destroy doesn't remove any |

### State of a block

A check gives each resource at most one `issue`:

| `issue` | When |
| --- | --- |
| `missing` | It is tracked and no longer exists in the cloud |
| `outside_state` | It is an orphan |
| `differs` | It is tracked and exists, but a property differs from the one deployed |
| `partial` | It is declared, but is neither tracked nor an orphan |

The first row that applies gives the `state` of the block:

| Condition | `state` |
| --- | --- |
| The last check of one of its clouds failed, or one of its clouds was never checked | `null` |
| Any resource with `missing` | `missing` |
| Any with `outside_state` | `outside_state` |
| No tracked resource | `not_deployed` |
| Any with `differs` or `partial` | `differs` |
| Any other case | `synced` |

- The clouds of a block are the one of its kind, or those of an `externalService`, plus those of its tracked resources. Only checked clouds count here, so a block of a cloud that was never a deploy target is `not_deployed`.
- A resource listed by several blocks counts for all of them.
- A block added to the diagram after the check is `not_deployed`, unless the first row applies. A block deleted from the diagram leaves `blocks`, and its resources with an `issue` move to `others`.
- Editing properties or wires without deploying never changes a state.
- After a successful destroy there are no tracked or declared resources. Once checked, every block is `not_deployed` with empty `resources`, `others` is empty and the project is `not_deployed`. Only orphans change this.
- A failed or cancelled destroy doesn't change the declared resources. A block that lost only some of its resources is `differs`, and one that lost all of them is `not_deployed`.
- In a project that never started a deploy every block is `not_deployed`.

**What counts as a difference:** only the properties that the deployed Terraform sets, including tags and labels, compared with their value in the Terraform state. These don't count:

- Values that the cloud computes or changes by itself, such as dates, versions and counters.
- Properties whose changes the deployed Terraform ignores.
- What Bifrost does outside Terraform, such as the keys and the Cloud SQL password and user of the `keys` step.

**What counts as existing:** a resource that the cloud keeps only while it finishes deleting it, such as a secret scheduled for deletion, doesn't exist.

### Orphans

A resource is an orphan only if all of this is true:

1. It exists in the place where the project is checked.
2. It is not in the Terraform state, compared by its cloud identifier and not only by its name.
3. Its tags or labels say that Bifrost manages it and give the id of this project.
4. Its type is one that Bifrost generates, and the cloud didn't create it by itself for another resource, such as the Cloud Run service behind a function.

| Cloud | Required tags or labels |
| --- | --- |
| AWS | `ManagedBy = "bifrost"` and `BifrostProjectId = {project id}` |
| Google Cloud | `managed-by = "bifrost"` and `bifrost-project-id = {project id}` |

- **The id tag is new:** the slug in `Project` and `project` can repeat between projects, so only the id proves ownership. The slug stays as it is and is not compared.
- **Where it is added:** in the default tags and labels of every provider, only in the files that a run executes. The Terraform shown in the app and in `get_terraform`, and the published repo, don't change.
- **Resources deployed before:** the first deploy after this feature adds the tag as an update in the plan. Until then, not having it is not a difference.
- **Not provable:** a resource without the id is never shown, even if its name or its other tags match. This includes orphans left by an earlier version of Bifrost and types that don't accept tags or labels. A deploy that conflicts with one may still adopt it, as "Adoption" says.

**Block of an orphan:** the one whose resource has the same type and cloud name, first in the Terraform of the saved diagram and then in the files of the runs that are kept. When the name ends in a generated part, only its fixed part is compared, and it matches only if a single resource fits. An orphan without a match, or whose block is no longer in the diagram, goes to `others`.

### Place of a check

- Each cloud is checked in the place of `Deployment` while it has tracked resources.
- If it has none, it is the place of the last `deploy` run that targeted that cloud, taken from the deploy record. If that run failed before knowing the account, it is the one of the saved settings.
- AWS uses the profile of the saved settings.
- Earlier places are not searched.

### What a check may do

- It only reads the cloud. It never creates, changes, deletes, imports or enables anything, including Google APIs. A disabled API counts as having no resources.
- Terraform may only run `init`, `validate`, `show`, `version` and `plan` with `-refresh-only`. A check never runs `apply`, `destroy`, `import`, `refresh` or a `state` command that writes.
- The Terraform state, its backup, the diagram, the generated files, the runs and `deployment` stay byte-for-byte the same.
- Its temporary files are deleted when it ends, fails or is cancelled. Those left by a server that closed are deleted before the next check. They are never published to GitHub.
- Each cloud is checked independently. A failure in one doesn't prevent or change the result of the other.

### Types

| Record | Field | Type | Meaning |
| --- | --- | --- | --- |
| `ProjectSync` | `state` | `missing`, `outside_state`, `differs`, `synced`, `not_deployed` or `null` | State of the project |
| `ProjectSync` | `checking` | boolean | A check is in progress |
| `ProjectSync` | `checkedAt` | ISO time or `null` | End of the last check in which every checked cloud answered |
| `ProjectSync` | `clouds` | list of `CloudCheck` | Checked clouds, `aws` first. Empty if the project never started a deploy |
| `CloudCheck` | `cloud` | `aws` or `gcp` | The cloud |
| `CloudCheck` | `checkedAt` | ISO time or `null` | Last time this cloud answered |
| `CloudCheck` | `attemptedAt` | ISO time or `null` | End of the last check, successful or not |
| `CloudCheck` | `error` | `{code, message}` or `null` | Why the last check of this cloud failed |
| `DeploySync` | All of `ProjectSync` | As above | As above |
| `DeploySync` | `blocks` | list of `{nodeId, state, resources}` | Every block of the saved diagram, in the order of `nodes` |
| `DeploySync` | `others` | list of `CheckedResource` | Resources with an `issue` that belong to no block of the diagram, such as those of a wire |
| `CheckedResource` | `address` | string | Terraform address. For an orphan without a match, its cloud identifier |
| `CheckedResource` | `type` | string | Terraform type |
| `CheckedResource` | `cloud` | `aws` or `gcp` | Its cloud |
| `CheckedResource` | `issue` | one of "State of a block" | What is wrong |

- `resources` is a list of `CheckedResource` with only those that have an `issue`. `resources` and `others` are sorted by `address`.
- `resources` is empty when `state` is `null` or `synced`. A `not_deployed` block lists `partial` ones when a deploy tried to create it and created nothing.
- A resource of a failed cloud is never listed, in `blocks` or in `others`.
- **State of the project:** `null` if any checked cloud failed or was never checked. Otherwise, the first of `missing`, `outside_state`, `differs` and `synced` that some block or entry of `others` has. In `others`, `partial` counts as `differs`. If there is none, it is `synced` when resources are tracked and `not_deployed` when they aren't.
- A failed check removes the states of that cloud at once, and the previous ones are not returned. `checkedAt` stays, so people know when it last answered.
- The next check in which the cloud answers sets `error` to `null` and brings the states back.
- While a check is in progress, the previous result is returned with its times.

### On disk

**Deploy record:** Bifrost saves in `deploy/cloud-record.json` of the project what a check needs from the runs, so deleting old runs never changes which projects and clouds are checked.

| It keeps | Updated when |
| --- | --- |
| That the project started a deploy | A run of kind `deploy` is created |
| Each cloud that was a target, with the place of its last `deploy` run | A run of kind `deploy` is created, and again when it knows the account |
| The declared resources, with address, type and `nodeIds` | A deploy reaches `apply`, or a destroy succeeds, which empties the list |

- It never has credentials, secrets or property values, and it is not published to GitHub. A check never writes it.
- If it is missing or unreadable, it is rebuilt from the runs that are kept, `Deployment` and the state. A project with a `deploy` run, a `Deployment` or tracked resources started a deploy. If no run tells the declared resources, they are the tracked ones.
- A project with an empty state and no runs left is still checked, so its orphans keep appearing.

**Last result:** it is saved in `deploy/cloud-check.json` of the project, so it survives a restart. It never has property values, outputs, credentials or secrets, and it is not published to GitHub. A missing or unreadable file means that the project was never checked.

## Tools

Types of `GET /api/system/tools`, in `packages/shared/src/system.ts`. Their values are in "Tools" in [api.md](api.md).

```ts
type ToolId = "terraform" | "aws" | "gcloud" | "gh";

interface InstallStep {
  kind: "install" | "sign-in";
  /** Explanation shown as text. It is never part of the command. */
  note: string | null;
  /** Exactly what the person runs, in one line. */
  command: string;
}

interface ToolStatusResponse {
  id: ToolId;
  label: string;
  found: boolean;
  path: string | null;
  version: string | null;
  required: boolean;
  purpose: string;
  install: InstallStep[];
  /** Official install page, always https. */
  installUrl: string;
}

interface ToolsResponse {
  tools: ToolStatusResponse[];
  ready: boolean;
}
```

- Every tool has at least one step of kind `install`, and those come before the `sign-in` ones.
- A tool not found has `path` and `version` as `null`. A found tool always has `path`, and its `version` is `null` when it didn't tell it.

## Setup guide

What the guide remembers, in the `localStorage` of the web under the key `bifrost.setupGuide`, as JSON. It is never sent to the server.

```ts
interface SetupGuideState {
  clouds: CloudProvider[];
  step: "welcome" | "tools" | "ready";
  complete: boolean;
}
```

| Field | Fresh value | Changes when |
| --- | --- | --- |
| `clouds` | `[]` | The person changes a choice. It has no repeated values |
| `step` | `welcome` | The guide shows another step, also when it is reopened by hand, which saves `welcome` |
| `complete` | `false` | The guide closes as complete. It never goes back to `false` |

- Every change is saved at once, so a reload without closing the guide opens it at the same step.
- **Between launches:** it survives quitting and reopening the installed app, as well as a reload, so the clouds, the step and the completion are kept.
  - The storage belongs to the address of the app. If its usual port is taken and it starts on another one, the guide starts as fresh there. The saved value is back with the usual port.
- **Several windows or tabs:** they share the saved value. Each change reads it again and writes only the field that changed, so an older window never undoes a completion, and never changes the clouds unless the person chooses them there.
  - If two windows change the same field, the last change stays, except that `complete` stays `true`.
  - An open guide doesn't react to changes from another window. Opening the guide reads the saved value again.
- The result of a tools check is never saved.
- **Reading:** a missing value, invalid JSON or something that isn't an object counts as fresh. Otherwise each field is read by itself, and an invalid one takes its fresh value. Unknown clouds are dropped.
- With no clouds left, `step` is `welcome`.
- If `localStorage` can't be read or written, the guide works in memory until the page reloads and shows no error.
- The key of the missing-tools dialog, `bifrost.toolsCheck.dismissed`, doesn't change, and the guide never writes it.
