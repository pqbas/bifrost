import { FARGATE_DOCKERFILE, fargateBlock, fargateCpuMemory } from "@bifrost/shared";
import type { NamedNode } from "../../../features/terraform/domain/model.js";
import { incoming, settings } from "../../../features/terraform/domain/topology.js";
import { physical, wiredEnv } from "../../../features/handoff/domain/context.js";
import { bullet, code, connectionEffect, envTable, fence, header, identity, mdAccessPermissions, permissionList, sections, todo, type DocInput } from "../../../features/handoff/domain/doc-kit.js";
import type { Starter } from "../../../features/handoff/domain/model.js";
import { renderTemplate } from "../../../features/handoff/domain/template.js";
import { hashComment, html } from "../../../shared/escape.js";
import type { HandoffBehavior } from "../../model.js";
import dockerfileTemplate from "./Dockerfile.tmpl" with { type: "text" };

const DEFAULT_IMAGE = fargateBlock.defaults.image;

const usesDefaultImage = (n: NamedNode): boolean => settings.fargate(n).image === DEFAULT_IMAGE;

function fargateStarter(svc: NamedNode): Starter {
  const port = settings.fargate(svc).containerPort;
  return {
    entry: FARGATE_DOCKERFILE,
    files: [
      { path: FARGATE_DOCKERFILE, content: renderTemplate(dockerfileTemplate, { label: svc.label, port }, hashComment) },
      { path: "index.html", content: `<!doctype html>\n<title>${html(svc.label)}</title>\n<p>ok</p>\n` },
    ],
  };
}

function fargateDoc(input: DocInput): string {
  const { t, n, place } = input;
  const s = settings.fargate(n);
  const { cpu, memoryMb } = fargateCpuMemory(s.size);
  const env = wiredEnv(t, n, place);
  return sections(
    header(input, "Servicio de contenedores en ECS Fargate. Corre la imagen que pongas en sus propiedades."),
    [
      identity(input, [
        bullet("Imagen", code(s.image)),
        bullet("Puerto del contenedor", String(s.containerPort)),
        bullet("CPU y memoria", `${cpu} unidades y ${memoryMb} MB`),
        bullet("Tareas", String(s.desiredCount)),
        bullet("Logs", code(`/ecs/${physical(n, place)}`)),
      ]),
      bullet("Estado", input.placeholder ? "provisional, sigue corriendo la imagen de nginx por defecto" : "usa una imagen propia"),
    ].join("\n"),
    "## Qué le llega",
    incoming(t, n).length ? incoming(t, n).map((c) => `- ${connectionEffect(c)}`).join("\n") : "Nada en el diagrama le envía tráfico.",
    "## A qué tiene acceso",
    "El contenedor recibe estas variables de entorno.",
    envTable(env),
    "### Permisos IAM del task role",
    permissionList(mdAccessPermissions(t, n)),
    "## Código e imagen",
    sections(
      `Bifrost no construye imágenes. La carpeta trae un ${code(FARGATE_DOCKERFILE)} de partida. Constrúyelo, súbelo a ECR y pon la URI en la propiedad **Imagen** del bloque.`,
      fence(
        "bash",
        [
          `aws ecr create-repository --repository-name ${physical(n, place)} --region ${place.region}`,
          `aws ecr get-login-password --region ${place.region} | docker login --username AWS --password-stdin ${place.accountKnown ? place.account : "<cuenta>"}.dkr.ecr.${place.region}.amazonaws.com`,
          `docker build --platform linux/amd64 -t ${place.accountKnown ? place.account : "<cuenta>"}.dkr.ecr.${place.region}.amazonaws.com/${physical(n, place)}:v1 .`,
          `docker push ${place.accountKnown ? place.account : "<cuenta>"}.dkr.ecr.${place.region}.amazonaws.com/${physical(n, place)}:v1`,
        ].join("\n"),
      ),
      `La tarea corre en x86_64. La imagen debe escuchar en el puerto ${s.containerPort} y responder 200 en el health check del balanceador.`,
    ).trimEnd(),
    "## Desplegar",
    "Cambia la imagen en las propiedades del bloque y pulsa **Desplegar** en Bifrost. Usa etiquetas nuevas (v2, v3) en vez de reutilizar latest, así el plan detecta el cambio.",
    "## Pendientes por decidir",
    [
      todo("Publicar una imagen propia y ponerla en el bloque", s.image !== DEFAULT_IMAGE),
      todo("Definir CPU, memoria y número de tareas con carga real"),
      todo("Configurar autoescalado y alarmas del servicio"),
    ].join("\n"),
  );
}

export const fargateHandoff: HandoffBehavior = {
  doc: fargateDoc,
  summary: (_t, n) => `Imagen ${settings.fargate(n).image}.`,
  starter: (_t, n) => fargateStarter(n),
  placeholder: usesDefaultImage,
  arn: (name, place, account) => `arn:aws:ecs:${place.region}:${account}:service/${name}/${name}`,
};
