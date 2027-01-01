import { EC2_USER_DATA_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { wiredEnv, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, envTable, fence, folderOf, header, identity, mdAccessPermissions, permissionList, sections, statusLine, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { hashComment } from "../../../shared/escape.js";
import { ENV_FILE, placeholderAppScript } from "./terraform.js";
import { AwsBlockHandoff } from "../contract.js";
import ec2Template from "./user-data.sh.tmpl" with { type: "text" };

class Ec2Handoff extends AwsBlockHandoff {
  doc(input: DocInput): string {
    const { t, n, place } = input;
    const s = settings.ec2(n);
    const env = wiredEnv(t, n, place);
    return sections(
      header(input, "Virtual machine in the default VPC. Its code is the startup script in this folder."),
      [
        identity(input, [
          bullet("Instance type", code(s.instanceType)),
          bullet("App port", String(s.appPort)),
          bullet("Open to the internet", s.openToInternet ? "yes" : "no"),
          bullet("Startup script", code(`${folderOf(input.slug)}${EC2_USER_DATA_FILE}`)),
          bullet("Access", "Session Manager, no SSH or keys"),
        ]),
        statusLine(input, "code"),
      ].join("\n"),
      "## What reaches it",
      incoming(t, n).length ? incoming(t, n).map((c) => `- ${connectionEffect(c)}`).join("\n") : `Nothing in the diagram sends it traffic. ${s.openToInternet ? `It receives internet traffic on port ${s.appPort}.` : ""}`.trim(),
      "## What it can access",
      `Bifrost writes ${code(ENV_FILE)} with these variables before running your script.`,
      envTable(env),
      "### IAM permissions",
      permissionList([...mdAccessPermissions(t, n), { sid: "AmazonSSMManagedInstanceCore", actions: ["ssm:*", "ssmmessages:*"], on: "Session Manager" }]),
      "## Code",
      [
        `- ${code(EC2_USER_DATA_FILE)} runs once, as root, when the instance is created. Editing it replaces the instance on the next deploy.`,
        "- For a real app, the script usually downloads an artifact (for example from S3) and registers it as a systemd service that reads the variables file.",
        "- User data is limited to 16 KB. For anything larger, use your own AMI or a container.",
      ].join("\n"),
      "## Test",
      fence("bash", [`aws ssm start-session --target <instance id> --region ${place.region}`, "sudo journalctl -u app -f", "sudo cat /var/log/cloud-init-output.log"].join("\n")),
      "## Deploy",
      "Save the script and click **Deploy** in Bifrost. The deploy output includes the instance id and public IP.",
      "## Open decisions",
      [
        todo(`Replace the test server in ${code(EC2_USER_DATA_FILE)} with the real install`, !input.placeholder),
        todo("Decide how the code reaches the instance (S3 artifact, own AMI or container)"),
        todo("Define a health check and alarms for the instance"),
      ].join("\n"),
    );
  }

  summary(): string {
    return `Startup script in ${EC2_USER_DATA_FILE}.`;
  }

  override starter(t: Topology, vm: NamedNode, place: Place): Starter {
    const port = settings.ec2(vm).appPort;
    const env = wiredEnv(t, vm, place).map((e) => ({ name: e.key, meaning: e.meaning }));
    const content = renderTemplate(ec2Template, { label: vm.label, envFile: ENV_FILE, env, port, script: placeholderAppScript(port) }, hashComment);
    return { entry: EC2_USER_DATA_FILE, files: [{ path: EC2_USER_DATA_FILE, content: content.endsWith("\n") ? content : `${content}\n` }] };
  }

  override arn(_name: string, place: Place, account: string): string {
    return `arn:aws:ec2:${place.region}:${account}:instance/<instance id>`;
  }
}

export const ec2Handoff = new Ec2Handoff();
