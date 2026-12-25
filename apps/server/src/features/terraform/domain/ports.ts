import type { TerraformFile } from "@bifrost/shared";

export interface TerraformFileStore {
  write(projectId: string, files: TerraformFile[]): Promise<void>;
}
