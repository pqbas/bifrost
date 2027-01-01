import type { AWS_ADOPTABLE_TYPES } from "@bifrost/shared";

const byName = (name: string): string => name;

export const AWS_IMPORT_IDS: Readonly<Record<keyof typeof AWS_ADOPTABLE_TYPES, (name: string) => string>> = {
  aws_iam_role: byName,
  aws_lambda_function: byName,
  aws_dynamodb_table: byName,
};
