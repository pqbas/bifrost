import type { TemplateListResponse, TemplateResponse } from "@bifrost/shared";
import { kindsOf, type Template } from "./domain.js";

const toTemplateOut = (t: Template): TemplateResponse => ({
  id: t.id,
  name: t.name,
  description: t.description,
  kinds: kindsOf(t.diagram),
  blocks: t.diagram.nodes.length,
  connections: t.diagram.edges.length,
});

export const toTemplateListOut = (templates: Template[]): TemplateListResponse => ({ templates: templates.map(toTemplateOut) });
