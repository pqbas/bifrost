<p align="center">
  <img src="logo.gif" alt="Bifrost logo" width="160">
</p>

<h1 align="center">Bifrost</h1>

<p align="center">Draw your AWS and Google Cloud architecture, deploy it in one click and hand it off to your team.</p>

<p align="center">
  <img src="docs/media/demo.gif" alt="Demo of Bifrost drawing an orders API and deploying it to AWS" width="100%">
</p>

<p align="center"><sub>A real run in the Mac app: draw an orders API with API Gateway, Lambda, SQS, DynamoDB, S3 and SNS, then deploy it to AWS with Terraform.</sub></p>

## Features

- **Draw:** Wire AWS and Google Cloud blocks on one canvas like a circuit.
  Connections that a cloud doesn't support, or between two clouds, are refused.
- **AI agent:** Let an AI agent draw for you over MCP.
  Only a person can deploy, destroy or publish.
- **Deploy:** One click turns the diagram into Terraform and runs it on the
  account or project you confirm, with a live log. You can destroy it too.
- **Real state:** Each block shows its real state in the cloud.
  A partial deploy is reported as partial, with what is missing, and you can
  adopt resources left behind by a failed deploy.
- **External services:** Add OpenAI, Anthropic, Stripe, Neon, Supabase or a
  custom API as blocks. Their keys live in one `.env` per project, outside the
  project folder, and stay out of Terraform.
- **GitHub:** One click creates a GitHub repo with the Terraform and starter
  code, invites your team and keeps it in sync without overwriting their code.

## Quick start

1. Install Terraform; the AWS CLI for AWS; the gcloud CLI for Google Cloud;
   the GitHub CLI (`gh`) for publishing to GitHub.
2. Download the latest `.dmg` from [Releases](../../releases/latest) and drag
   Bifrost to Applications.
3. The app is not signed by Apple, so the first time you open it, go to Privacy
   & Security in System Settings and click "Open Anyway".

To run from source with [Bun](https://bun.sh):

```sh
bun install
bun run dev  # http://127.0.0.1:5173
```

To connect an AI agent, click **MCP** in the top bar and copy the command.

## Supported services

| Cloud | Services |
| --- | --- |
| AWS | API Gateway, Lambda, SQS, SNS, EventBridge, Step Functions, DynamoDB, S3, RDS, ElastiCache Redis, EC2, ECS Fargate, Application Load Balancer, Textract, Bedrock |
| Google Cloud | API Gateway, Cloud Run, Cloud Functions, Pub/Sub, Eventarc, Workflows, Cloud Scheduler, Firestore, Cloud Storage, Cloud SQL, Memorystore, Cloud Load Balancing, Vertex AI |

See the [roadmap](ROADMAP.md) for what is done.

## License

Bifrost is licensed under [AGPL-3.0-or-later](LICENSE). If you need other terms,
a [commercial license](LICENSE-COMMERCIAL.md) is available.
