import { EC2_USER_DATA_FILE } from "@bifrost/shared";
import type { NamedNode, Topology } from "../../../features/terraform/domain/model.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { wiredEnv, type Place } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, envTable, fence, folderOf, header, identity, mdAccessPermissions, permissionList, sections, statusLine, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { hashComment } from "../../../shared/escape.js";
import type { HandoffBehavior } from "../../model.js";
import { ENV_FILE, placeholderAppScript } from "./terraform.js";
import ec2Template from "./user-data.sh.tmpl" with { type: "text" };

function ec2Starter(t: Topology, vm: NamedNode, place: Place): Starter {
  const port = settings.ec2(vm).appPort;
  const env = wiredEnv(t, vm, place).map((e) => ({ name: e.key, meaning: e.meaning }));
  const content = renderTemplate(ec2Template, { label: vm.label, envFile: ENV_FILE, env, port, script: placeholderAppScript(port) }, hashComment);
  return { entry: EC2_USER_DATA_FILE, files: [{ path: EC2_USER_DATA_FILE, content: content.endsWith("\n") ? content : `${content}\n` }] };
}

function ec2Doc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.ec2(n);
  const env = wiredEnv(t, n, place);
  return sections(
    header(input, "Máquina virtual en la VPC por defecto. Su código es el script de arranque de esta carpeta."),
    [
      identity(input, [
        bullet("Tipo de instancia", code(s.instanceType)),
        bullet("Puerto de la app", String(s.appPort)),
        bullet("Abierta a internet", s.openToInternet ? "sí" : "no"),
        bullet("Script de arranque", code(`${folderOf(input.slug)}${EC2_USER_DATA_FILE}`)),
        bullet("Acceso", "Session Manager, sin SSH ni llaves"),
      ]),
      statusLine(input, "code"),
    ].join("\n"),
    "## Qué le llega",
    incoming(t, n).length ? incoming(t, n).map((c) => `- ${connectionEffect(c)}`).join("\n") : `Nada en el diagrama le envía tráfico. ${s.openToInternet ? `Recibe tráfico de internet en el puerto ${s.appPort}.` : ""}`.trim(),
    "## A qué tiene acceso",
    `Bifrost escribe ${code(ENV_FILE)} antes de correr tu script, con estas variables.`,
    envTable(env),
    "### Permisos IAM",
    permissionList([...mdAccessPermissions(t, n), { sid: "AmazonSSMManagedInstanceCore", actions: ["ssm:*", "ssmmessages:*"], on: "Session Manager" }]),
    "## Código",
    [
      `- ${code(EC2_USER_DATA_FILE)} corre una vez, como root, al crear la instancia. Editarlo reemplaza la instancia en el siguiente despliegue.`,
      "- Para una app real, el script suele descargar un artefacto (por ejemplo de S3) y registrarlo como servicio systemd que lea el archivo de variables.",
      "- El user data tiene un límite de 16 KB. Para algo más grande usa una AMI propia o un contenedor.",
    ].join("\n"),
    "## Probar",
    fence("bash", [`aws ssm start-session --target <id de la instancia> --region ${place.region}`, "sudo journalctl -u app -f", "sudo cat /var/log/cloud-init-output.log"].join("\n")),
    "## Desplegar",
    "Guarda el script y pulsa **Desplegar** en Bifrost. La salida del despliegue trae el id y la IP pública de la instancia.",
    "## Pendientes por decidir",
    [
      todo(`Reemplazar el servidor de prueba de ${code(EC2_USER_DATA_FILE)} por la instalación real`, !input.placeholder),
      todo("Decidir cómo llega el código a la instancia (artefacto en S3, AMI propia o contenedor)"),
      todo("Definir un health check y alarmas de la instancia"),
    ].join("\n"),
  );
}

export const ec2Handoff: HandoffBehavior = {
  doc: ec2Doc,
  summary: () => `Script de arranque en ${EC2_USER_DATA_FILE}.`,
  starter: ec2Starter,
  arn: (_name, place, account) => `arn:aws:ec2:${place.region}:${account}:instance/<id de la instancia>`,
};
