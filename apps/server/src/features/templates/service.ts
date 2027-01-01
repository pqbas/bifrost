import type { Template, TemplateCatalog } from "./domain.js";

export const listTemplates = (catalog: TemplateCatalog): Promise<Template[]> => catalog.list();
