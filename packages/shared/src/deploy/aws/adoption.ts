export const AWS_ADOPTABLE_TYPES = {
  aws_iam_role: "IAM role",
  aws_lambda_function: "Lambda function",
  aws_dynamodb_table: "DynamoDB table",
} as const;

export const AWS_UNADOPTABLE_TYPES = { aws_s3_bucket: "S3 bucket" } as const;
