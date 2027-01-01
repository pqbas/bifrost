import { describe, expect, test } from "bun:test";
import type { Diagram, DiagramNode } from "@bifrost/shared";
import { edge, node } from "#tests/fixtures.js";
import { fileOf, pathsOf, plan, withNodes, withProps } from "#tests/handoff-plan.js";

const docOf = (diagram: Diagram, slug: string): string => fileOf(plan(diagram), `code/${slug}/HANDOFF.md`);
const aloneDoc = (n: DiagramNode, slug: string): string => docOf(withNodes([n]), slug);

function expectLines(doc: string, lines: readonly string[]): void {
  const actual = doc.split("\n");
  for (const line of lines) expect(actual).toContain(line);
}

const api = node("api", "cloudRun", "Api");
const worker = node("worker", "cloudFunctions", "Worker");

const UNUSED = "Nothing in the diagram uses it yet.";
const COMPUTE_IDLE = [
  "Nothing in the diagram calls it yet. Whoever has permission can call its URL.",
  "It has no environment variables. Draw an arrow from this block to a table, queue, bucket or other service and Bifrost creates the variable and the permission.",
  "Only the basic permissions of its role.",
  "It has no connections in the diagram yet.",
];

describe("Google Cloud block docs", () => {
  test("API Gateway lists the route of each service", () => {
    const gateway = withProps(node("gw", "gcpApiGateway", "Public API"), { kind: "gcpApiGateway", location: "europe-west1" });
    const resize = node("resize", "cloudFunctions", "Resize");
    const doc = docOf(withNodes([gateway, api, resize], [edge("gw", "api"), edge("gw", "resize")]), "public-api");
    expectLines(doc, [
      '# API Gateway "Public API"',
      "- **Physical name:** `shop-public-api`",
      "- **Gateway location:** `europe-west1`",
      '- **Route:** `/api/**` goes to Cloud Run "Api"',
      '- **Route:** `/resize/**` goes to Cloud Functions "Resize"',
      '- API Gateway "Public API" sends its requests to Cloud Run "Api".',
      '- API Gateway "Public API" sends its requests to Cloud Functions "Resize".',
      "- The services behind it stay private and only accept the gateway's service account.",
      "- [ ] Set limits against abuse",
    ]);
    const idle = "It has no services behind it yet, so no gateway is created.";
    expect(doc).not.toContain(idle);
    expectLines(docOf(withNodes([gateway, api], [edge("gw", "api")]), "public-api"), ['- **Route:** `/**` goes to Cloud Run "Api"']);
    expectLines(aloneDoc(gateway, "public-api"), [idle]);
  });

  test("Cloud Functions covers its settings, trigger, variables, roles and local run", () => {
    const fn = withProps(worker, { kind: "cloudFunctions", entryPoint: "processJob", memoryMb: 1024, timeoutSeconds: 120, maxInstances: 7 });
    const doc = docOf(withNodes([node("jobs", "pubsub", "Jobs"), fn, node("orders", "firestore", "Orders")], [edge("jobs", "worker"), edge("worker", "orders")]), "worker");
    expectLines(doc, [
      '# Cloud Functions "Worker"',
      "- **Physical name:** `shop-worker`",
      "- **Runtime:** `nodejs24`",
      "- **Entry point:** `processJob`, exported by `index.mjs`",
      "- **Memory:** 1024 MiB",
      "- **Timeout:** 120 s",
      "- **Instances:** up to 7",
      '- Receives each message of Pub/Sub "Jobs" as an HTTP POST, with the data in message.data in base64.',
      '| `ORDERS_DATABASE` | Id of the database Firestore "Orders" | `shop-orders` |',
      '- **datastore.user:** `roles/datastore.user` on Firestore "Orders"',
      '- Pub/Sub "Jobs", name `shop-jobs`. Pub/Sub "Jobs" sends every message to Cloud Functions "Worker".',
      '- Firestore "Orders", name `shop-orders`. Cloud Functions "Worker" can use Firestore "Orders" (ORDERS_DATABASE).',
      "pnpm exec functions-framework --target=processJob --port=8080",
      "- [ ] Tune memory (1024 MiB) and timeout (120 s) with real measurements",
    ]);
    for (const idle of COMPUTE_IDLE) expect(doc).not.toContain(idle);
    expectLines(aloneDoc(fn, "worker"), COMPUTE_IDLE);
  });

  test("Cloud Load Balancing gets no doc, and the rest of the handoff explains it", () => {
    const front = node("lb", "cloudLoadBalancing", "Front door");
    const row = "| Front door | Cloud Load Balancing | not needed | ready | |";
    const p = plan(withNodes([front, api], [edge("lb", "api")]));
    expect(pathsOf(p).filter((path) => path.startsWith("code/front-door/"))).toEqual([]);
    expect(p.view.blocks.map((b) => b.nodeId)).toEqual(["api"]);
    expectLines(fileOf(p, "HANDOFF.md"), [
      row,
      '- Cloud Load Balancing "Front door" → Cloud Run "Api"',
      '- Cloud Load Balancing "Front door" sends its requests to Cloud Run "Api".',
    ]);
    expectLines(fileOf(p, "code/api/HANDOFF.md"), [
      '- Answers HTTP requests from Cloud Load Balancing "Front door".',
      "- **Who can call it:** only through the load balancer, which is open to the internet. Its own URL doesn't answer from outside",
      '- Cloud Load Balancing "Front door", name `shop-front-door`. Cloud Load Balancing "Front door" sends its requests to Cloud Run "Api".',
    ]);
    expectLines(fileOf(plan(withNodes([front])), "HANDOFF.md"), [row, "No connections."]);
  });

  test("Cloud Run covers its settings, trigger, variables, roles and Dockerfile", () => {
    const run = withProps(api, { kind: "cloudRun", containerPort: 9090, size: "2/2048", minInstances: 1, maxInstances: 5 });
    const doc = docOf(withNodes([node("gw", "gcpApiGateway", "Public API"), run, node("files", "cloudStorage", "Files")], [edge("gw", "api"), edge("api", "files")]), "api");
    expectLines(doc, [
      '# Cloud Run "Api"',
      "- **Physical name:** `shop-api`",
      "- **Image:** built by Google from this folder",
      "- **Container port:** 9090",
      "- **CPU and memory:** 2 vCPU and 2048 MiB",
      "- **Instances:** from 1 to 5",
      '- Answers HTTP requests from API Gateway "Public API".',
      '| `FILES_BUCKET` | Name of the bucket Cloud Storage "Files" | `<project>-shop-files` |',
      '- **storage.objectUser:** `roles/storage.objectUser` on Cloud Storage "Files"',
      '- API Gateway "Public API", name `shop-public-api`. API Gateway "Public API" sends its requests to Cloud Run "Api".',
      '- Cloud Storage "Files", name `<project>-shop-files`. Cloud Run "Api" can use Cloud Storage "Files" (FILES_BUCKET).',
      "The image comes from the `Dockerfile`. You can change the language, as long as the container listens on the port in `PORT`.",
      "PORT=9090 node server.mjs",
    ]);
    for (const idle of COMPUTE_IDLE) expect(doc).not.toContain(idle);
    expectLines(aloneDoc(run, "api"), COMPUTE_IDLE);
  });

  test("Cloud Scheduler covers its schedule, time zone and target", () => {
    const nightly = withProps(node("cron", "cloudScheduler", "Nightly"), { kind: "cloudScheduler", schedule: "30 3 * * *", timeZone: "America/Lima" });
    const doc = docOf(withNodes([nightly, api], [edge("cron", "api")]), "nightly");
    expectLines(doc, [
      '# Cloud Scheduler "Nightly"',
      "- **Physical name:** `shop-nightly`",
      "- **Schedule:** `30 3 * * *`",
      "- **Time zone:** `America/Lima`",
      '- Cloud Scheduler "Nightly" calls Cloud Run "Api" on its schedule.',
      "- Two runs can overlap if one takes longer than the interval.",
    ]);
    const idle = "It calls nothing yet, so it has no jobs.";
    expect(doc).not.toContain(idle);
    expectLines(aloneDoc(nightly, "nightly"), [idle]);
  });

  test("Cloud SQL covers its engine, variables and the steps to deploy without Bifrost", () => {
    const db = withProps(node("db", "cloudSql", "Main db"), { kind: "cloudSql", engineVersion: "16", tier: "db-g1-small", storageGb: 25, databaseName: "shop", userName: "shop_user" });
    const doc = docOf(withNodes([api, db], [edge("api", "db")]), "main-db");
    expectLines(doc, [
      '# Cloud SQL "Main db"',
      "- **Physical name:** `shop-main-db`",
      "- **Version:** PostgreSQL 16",
      "- **Machine:** `db-g1-small`",
      "- **Disk:** 25 GB",
      "- **Database and user:** `shop` and `shop_user`",
      '- Cloud Run "Api" can use Cloud SQL "Main db" (MAIN_DB_CONNECTION_NAME, MAIN_DB_DATABASE, MAIN_DB_USER, MAIN_DB_PASSWORD_SECRET_NAME).',
      "## Deploying without Bifrost",
      "1. Generate a password and add it as a new version of the secret `shop-main-db--password`.",
      "2. Create the user `shop_user` in the instance `shop-main-db` with that same password, or change its password if the user already exists.",
      "- [ ] Choose a migration tool and who runs it",
    ]);
    expect(doc).not.toContain(UNUSED);
    expectLines(aloneDoc(db, "main-db"), [UNUSED]);
  });

  test("Cloud Storage covers its class, versioning, readers and listeners", () => {
    const files = withProps(node("files", "cloudStorage", "Files"), { kind: "cloudStorage", storageClass: "NEARLINE", versioning: true });
    const doc = docOf(withNodes([api, files, node("events", "eventarc", "Events")], [edge("api", "files"), edge("files", "events")]), "files");
    expectLines(doc, [
      '# Cloud Storage "Files"',
      "- **Physical name:** `<project>-shop-files`",
      "- **Storage class:** `NEARLINE`",
      "- **Versioning:** on",
      '- Cloud Run "Api" can use Cloud Storage "Files" (FILES_BUCKET).',
      '- Eventarc "Events" listens to the events of Cloud Storage "Files".',
      "- To let a person upload or download without a login, create a signed URL from the code.",
    ]);
    expect(doc).not.toContain(UNUSED);
    expectLines(aloneDoc(files, "files"), [UNUSED]);
  });

  test("Eventarc covers its source and target, and the bucket event only for a bucket", () => {
    const events = withProps(node("events", "eventarc", "Events"), { kind: "eventarc", storageEvent: "deleted" });
    const doc = docOf(withNodes([node("files", "cloudStorage", "Files"), events, api], [edge("files", "events"), edge("events", "api")]), "events");
    expectLines(doc, [
      '# Eventarc "Events"',
      "- **Physical name:** `shop-events`",
      "- **Bucket event:** `deleted`",
      '- Eventarc "Events" listens to the events of Cloud Storage "Files".',
      '- Eventarc "Events" sends its events to Cloud Run "Api".',
      "- Events arrive as an HTTP POST in CloudEvents format, with the type and source in the ce- headers.",
    ]);
    const fromTopic = docOf(withNodes([node("jobs", "pubsub", "Jobs"), events], [edge("jobs", "events")]), "events");
    expectLines(fromTopic, ['- Eventarc "Events" listens to the events of Pub/Sub "Jobs".']);
    expect(fromTopic).not.toContain("Bucket event");
    const idle = "It has no sources and no targets yet.";
    expect(doc).not.toContain(idle);
    expectLines(aloneDoc(events, "events"), [idle]);
  });

  test("Firestore covers who uses it and its database id", () => {
    const orders = node("orders", "firestore", "Orders");
    const doc = docOf(withNodes([api, orders], [edge("api", "orders")]), "orders");
    expectLines(doc, [
      '# Firestore "Orders"',
      "- **Physical name:** `shop-orders`",
      '- Cloud Run "Api" can use Firestore "Orders" (ORDERS_DATABASE).',
      "- Pass the database id to the client library. If you leave it out, the client looks for the database named (default).",
      "- [ ] Decide which queries need composite indexes",
    ]);
    expect(doc).not.toContain(UNUSED);
    expectLines(aloneDoc(orders, "orders"), [UNUSED]);
  });

  test("Memorystore covers its version, tier, variables and password", () => {
    const cache = withProps(node("cache", "memorystore", "Cache"), { kind: "memorystore", redisVersion: "7.0", tier: "standard", memorySizeGb: 3 });
    const doc = docOf(withNodes([api, cache], [edge("api", "cache")]), "cache");
    expectLines(doc, [
      '# Memorystore "Cache"',
      "- **Physical name:** `shop-cache`",
      "- **Version:** Redis 7.0",
      "- **Memory:** 3 GiB",
      "- **Tier:** standard, with a replica in another zone",
      '- Cloud Run "Api" can use Memorystore "Cache" (CACHE_HOST, CACHE_PORT, CACHE_AUTH_SECRET_NAME).',
      "- It asks for a password (AUTH), which lives in Secret Manager. Read it at runtime with the name in the environment variable.",
    ]);
    expect(doc).not.toContain(UNUSED);
    expectLines(aloneDoc(cache, "cache"), [UNUSED]);
  });

  test("Pub/Sub covers its deadline, publisher and consumer", () => {
    const jobs = withProps(node("jobs", "pubsub", "Jobs"), { kind: "pubsub", ackDeadlineSeconds: 90 });
    const doc = docOf(withNodes([api, jobs, worker], [edge("api", "jobs"), edge("jobs", "worker")]), "jobs");
    expectLines(doc, [
      '# Pub/Sub "Jobs"',
      "- **Physical name:** `shop-jobs`",
      "- **Time to answer:** 90 s before the message is sent again",
      '- Cloud Run "Api" can use Pub/Sub "Jobs" (JOBS_TOPIC).',
      '- Pub/Sub "Jobs" sends every message to Cloud Functions "Worker".',
      "- A message arrives as an HTTP POST with its data in base64 in message.data. A 2xx answer marks it as done.",
    ]);
    const idle = "Nothing in the diagram publishes to it or receives from it yet.";
    expect(doc).not.toContain(idle);
    expectLines(aloneDoc(jobs, "jobs"), [idle]);
  });

  test("Vertex AI covers its model, location and variables", () => {
    const gemini = withProps(node("ai", "vertexAi", "Gemini"), { kind: "vertexAi", model: "gemini-custom", location: "europe-west4" });
    const doc = docOf(withNodes([api, gemini], [edge("api", "ai")]), "gemini");
    expectLines(doc, [
      '# Vertex AI "Gemini"',
      "- **Model:** `gemini-custom`",
      "- **Location:** `europe-west4`",
      '- Cloud Run "Api" can use Vertex AI "Gemini" (GEMINI_MODEL, GEMINI_LOCATION).',
      "- Use the Google Gen AI SDK of your language in Vertex AI mode, with the model and location in the environment variables.",
    ]);
    expect(doc).not.toContain(UNUSED);
    expectLines(aloneDoc(gemini, "gemini"), [UNUSED]);
  });

  test("Workflows covers what starts it and what it calls", () => {
    const flow = node("flow", "workflows", "Flow");
    const doc = docOf(withNodes([node("cron", "cloudScheduler", "Nightly"), flow, api], [edge("cron", "flow"), edge("flow", "api")]), "flow");
    expectLines(doc, [
      '# Workflows "Flow"',
      "- **Physical name:** `shop-flow`",
      '- Cloud Scheduler "Nightly" calls Workflows "Flow" on its schedule.',
      '- Workflows "Flow" can use Cloud Run "Api" (API_URL).',
      "- It passes the argument it was started with to every service it calls.",
    ]);
    const idle = "Nothing starts it and it calls nothing yet.";
    expect(doc).not.toContain(idle);
    expectLines(aloneDoc(flow, "flow"), [idle]);
  });
});

describe("Google Cloud doc variants", () => {
  test("a Python function doc names its own files and local run", () => {
    const doc = aloneDoc(withProps(worker, { kind: "cloudFunctions", runtime: "python313", entryPoint: "process_job" }), "worker");
    expectLines(doc, [
      "- **Runtime:** `python313`",
      "- **Entry point:** `process_job`, exported by `main.py`",
      "Add dependencies to `requirements.txt`, and Google installs them when it builds.",
      "pip install -r requirements.txt",
      "functions-framework --target process_job --port 8080",
    ]);
    expect(doc).not.toContain("package.json");
  });

  test("a Cloud Run doc with an image says the folder is not used", () => {
    const doc = aloneDoc(withProps(api, { kind: "cloudRun", image: "us-docker.pkg.dev/acme/web/api:v1" }), "api");
    expectLines(doc, [
      "- **Image:** `us-docker.pkg.dev/acme/web/api:v1`",
      "This block runs the image in its properties, so the code in `code/api/` is not used. Clear the image to deploy the folder instead.",
    ]);
    expect(doc).not.toContain("## Run locally");
  });

  test("the doc says who can call a service", () => {
    const connected = "- **Who can call it:** only the connected blocks and accounts with roles/run.invoker";
    const everyone = "- **Who can call it:** anyone on the internet";
    expectLines(aloneDoc(api, "api"), [connected]);
    expectLines(aloneDoc(worker, "worker"), [connected]);
    expectLines(aloneDoc(withProps(api, { kind: "cloudRun", publicAccess: true }), "api"), [everyone]);
    expectLines(aloneDoc(withProps(worker, { kind: "cloudFunctions", publicAccess: true }), "worker"), [everyone]);
  });

  test("a connected external service adds its secret and names the reader of each language", () => {
    const pay = withProps(node("pay", "externalService", "Payments"), { kind: "externalService", service: "stripe" });
    const python = withProps(worker, { kind: "cloudFunctions", runtime: "python313" });
    const p = plan(withNodes([api, python, pay], [edge("api", "pay"), edge("worker", "pay")]));
    const row =
      '| `PAYMENTS_SECRET_NAME` | Full name of the Secret Manager secret with the Stripe secret key of External service "Payments". Read it at runtime, never log it | `projects/<project>/secrets/shop-payments` |';
    const reader = (name: string): string =>
      `The variables that end in \`_SECRET_NAME\` hold the name of a secret, not its value. Read the value at runtime with \`${name}\`, which the starter includes, and never log it.`;
    expectLines(fileOf(p, "code/api/HANDOFF.md"), [row, reader("readSecret")]);
    expectLines(fileOf(p, "code/worker/HANDOFF.md"), [row, reader("read_secret")]);
  });
});

describe("Google Cloud project doc", () => {
  const projectDoc = (): string =>
    fileOf(
      plan(
        withNodes(
          [node("topic", "pubsub", "Orders topic"), api, node("orders", "firestore", "Orders"), node("gw", "gcpApiGateway", "Public API"), worker],
          [edge("worker", "orders"), edge("gw", "api"), edge("topic", "worker"), edge("api", "topic")],
        ),
      ),
      "HANDOFF.md",
    );

  test("lists each block with its service, mode, status and link", () => {
    expectLines(projectDoc(), [
      "| Orders topic | Pub/Sub | configuration | open decisions | [code/orders-topic/HANDOFF.md](code/orders-topic/HANDOFF.md) |",
      "| Api | Cloud Run | code | placeholder | [code/api/HANDOFF.md](code/api/HANDOFF.md) |",
      "| Orders | Firestore | configuration | open decisions | [code/orders/HANDOFF.md](code/orders/HANDOFF.md) |",
      "| Public API | API Gateway | configuration | open decisions | [code/public-api/HANDOFF.md](code/public-api/HANDOFF.md) |",
      "| Worker | Cloud Functions | code | placeholder | [code/worker/HANDOFF.md](code/worker/HANDOFF.md) |",
    ]);
  });

  test("lists the whole flow and every connection", () => {
    expectLines(projectDoc(), [
      '- API Gateway "Public API" → Cloud Run "Api" → Pub/Sub "Orders topic" → Cloud Functions "Worker" → Firestore "Orders"',
      '- API Gateway "Public API" sends its requests to Cloud Run "Api".',
      '- Cloud Run "Api" can use Pub/Sub "Orders topic" (ORDERS_TOPIC_TOPIC).',
      '- Pub/Sub "Orders topic" sends every message to Cloud Functions "Worker".',
      '- Cloud Functions "Worker" can use Firestore "Orders" (ORDERS_DATABASE).',
    ]);
  });

  test("orders the work from the data up, with a link in each step", () => {
    const doc = projectDoc();
    const start = doc.indexOf("## Build order");
    const order = doc.slice(start, doc.indexOf("## How to deploy", start));
    expect(order.split("\n").filter((line) => /^\d+\. /.test(line))).toEqual([
      '1. Decide Firestore "Orders". Collections and access patterns to define. See [code/orders/HANDOFF.md](code/orders/HANDOFF.md).',
      '2. Decide API Gateway "Public API". Sends requests to 1 service(s). See [code/public-api/HANDOFF.md](code/public-api/HANDOFF.md).',
      '3. Decide Pub/Sub "Orders topic". Delivers to 1 service(s). See [code/orders-topic/HANDOFF.md](code/orders-topic/HANDOFF.md).',
      '4. Build Cloud Functions "Worker". Receives each message of Pub/Sub "Orders topic" as an HTTP POST, with the data in message.data in base64. See [code/worker/HANDOFF.md](code/worker/HANDOFF.md).',
      '5. Build Cloud Run "Api". Answers HTTP requests from API Gateway "Public API". See [code/api/HANDOFF.md](code/api/HANDOFF.md).',
    ]);
  });

  test("shows only the Google Cloud region", () => {
    const regions = projectDoc().split("\n").filter((line) => /^- \*\*[^*]*region/i.test(line));
    expect(regions).toEqual(["- **Google Cloud region:** `us-central1` by default, or the one you pick when deploying."]);
  });

  test("says so when there are no arrows", () => {
    expectLines(fileOf(plan(withNodes([api])), "HANDOFF.md"), ["The diagram has no connections yet.", "No connections."]);
  });
});
