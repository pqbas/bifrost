<h1 align="center">Bifrost</h1>

<p align="center">Draw your cloud architecture, deploy it in one click and hand it off to your team.</p>

<p align="center">
  <img src="demo.gif?v=3" alt="Bifrost demo" width="100%">
</p>

https://github.com/user-attachments/assets/942b2d9a-e2dd-4ce0-b974-12784d2cda54

<p align="center"><sub>A real run in the Mac app: draw an orders API with API Gateway, Lambda, SQS, DynamoDB, S3 and SNS, then deploy it to AWS with Terraform.</sub></p>

## Features

- **Draw:** Wire AWS services on a canvas like a circuit, or let an AI agent
  draw them for you over MCP. Wires that don't exist in AWS are refused.
- **Deploy:** One click turns the diagram into Terraform and runs it on the AWS
  account you confirm, with a live log per step. Destroy is just as easy.
- **Push:** One click creates a GitHub repo with the Terraform and
  starter code for every block, invites your team and keeps it in sync without
  overwriting their code.

## Quick start

1. Install Terraform and the AWS CLI.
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
| Google Cloud | Planned |
| Azure | Planned |

See the [roadmap](ROADMAP.md) for what is done and what comes next.

## License

Apache 2.0
