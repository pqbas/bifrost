export interface AwsKind {
  type: string;
  arn: RegExp;
  read: (parts: readonly string[], arn: string) => string[];
}

const EXISTS = "{exists: `true`}";

const kind = (type: string, service: string, resource: string, read: AwsKind["read"]): AwsKind => ({
  type,
  arn: new RegExp(`^arn:[^:]+:${service}:[^:]*:[^:]*:${resource}$`),
  read,
});

const first = (list: string, fields: string): string => `${list}[0].{${fields}}`;

export const AWS_KINDS: readonly AwsKind[] = [
  kind("aws_apigatewayv2_api", "apigateway", "/apis/([^/]+)", ([id = ""]) => ["apigatewayv2", "get-api", "--api-id", id, "--query", "{name: Name}"]),
  kind("aws_apigatewayv2_stage", "apigateway", "/apis/([^/]+)/stages/(.+)", ([id = "", stage = ""]) => ["apigatewayv2", "get-stage", "--api-id", id, "--stage-name", stage, "--query", "{name: StageName}"]),
  kind("aws_cloudwatch_event_bus", "events", "event-bus/(.+)", ([name = ""]) => ["events", "describe-event-bus", "--name", name, "--query", "{name: Name}"]),
  kind("aws_cloudwatch_event_rule", "events", "rule/(?:(.+)/)?([^/]+)", ([bus = "default", name = ""]) => ["events", "describe-rule", "--name", name, "--event-bus-name", bus, "--query", "{name: Name}"]),
  kind("aws_cloudwatch_log_group", "logs", "log-group:([^:]+)", ([name = ""]) => ["logs", "describe-log-groups", "--log-group-name-prefix", name, "--query", first(`logGroups[?logGroupName=='${name}']`, "name: logGroupName")]),
  kind("aws_db_instance", "rds", "db:(.+)", ([id = ""]) => ["rds", "describe-db-instances", "--db-instance-identifier", id, "--query", first("DBInstances", "name: DBInstanceIdentifier, state: DBInstanceStatus")]),
  kind("aws_db_subnet_group", "rds", "subgrp:(.+)", ([name = ""]) => ["rds", "describe-db-subnet-groups", "--db-subnet-group-name", name, "--query", first("DBSubnetGroups", "name: DBSubnetGroupName")]),
  kind("aws_dynamodb_table", "dynamodb", "table/([^/]+)", ([name = ""]) => ["dynamodb", "describe-table", "--table-name", name, "--query", "Table.{name: TableName, state: TableStatus}"]),
  kind("aws_ecs_cluster", "ecs", "cluster/(.+)", ([name = ""]) => ["ecs", "describe-clusters", "--clusters", name, "--query", first("clusters", "name: clusterName, state: status")]),
  kind("aws_ecs_service", "ecs", "service/([^/]+)/([^/]+)", ([cluster = "", name = ""]) => ["ecs", "describe-services", "--cluster", cluster, "--services", name, "--query", first("services", "name: serviceName, state: status")]),
  kind("aws_ecs_task_definition", "ecs", "task-definition/(.+:\\d+)", ([revision = ""]) => ["ecs", "describe-task-definition", "--task-definition", revision, "--query", "taskDefinition.{name: family, state: status}"]),
  kind("aws_elasticache_cluster", "elasticache", "cluster:(.+)", ([id = ""]) => ["elasticache", "describe-cache-clusters", "--cache-cluster-id", id, "--query", first("CacheClusters", "name: CacheClusterId, state: CacheClusterStatus")]),
  kind("aws_elasticache_subnet_group", "elasticache", "subnetgroup:(.+)", ([name = ""]) => ["elasticache", "describe-cache-subnet-groups", "--cache-subnet-group-name", name, "--query", first("CacheSubnetGroups", "name: CacheSubnetGroupName")]),
  kind("aws_instance", "ec2", "instance/(.+)", ([id = ""]) => ["ec2", "describe-instances", "--instance-ids", id, "--query", "Reservations[0].Instances[0].{name: InstanceId, state: State.Name}"]),
  kind("aws_security_group", "ec2", "security-group/(.+)", ([id = ""]) => ["ec2", "describe-security-groups", "--group-ids", id, "--query", first("SecurityGroups", "name: GroupName")]),
  kind("aws_vpc_security_group_ingress_rule", "ec2", "security-group-rule/(.+)", ([id = ""]) => ["ec2", "describe-security-group-rules", "--security-group-rule-ids", id, "--query", first("SecurityGroupRules", "name: SecurityGroupRuleId, egress: IsEgress")]),
  kind("aws_lambda_function", "lambda", "function:([^:]+)", ([name = ""]) => ["lambda", "get-function-configuration", "--function-name", name, "--query", "{name: FunctionName}"]),
  kind("aws_lambda_event_source_mapping", "lambda", "event-source-mapping:(.+)", ([id = ""]) => ["lambda", "get-event-source-mapping", "--uuid", id, "--query", "{name: UUID, state: State}"]),
  kind("aws_lb", "elasticloadbalancing", "loadbalancer/app/([^/]+)/[^/]+", (_, arn) => ["elbv2", "describe-load-balancers", "--load-balancer-arns", arn, "--query", first("LoadBalancers", "name: LoadBalancerName")]),
  kind("aws_lb_target_group", "elasticloadbalancing", "targetgroup/([^/]+)/[^/]+", (_, arn) => ["elbv2", "describe-target-groups", "--target-group-arns", arn, "--query", first("TargetGroups", "name: TargetGroupName")]),
  kind("aws_lb_listener", "elasticloadbalancing", "listener/app/[^/]+/[^/]+/([^/]+)", (_, arn) => ["elbv2", "describe-listeners", "--listener-arns", arn, "--query", first("Listeners", "name: ListenerArn")]),
  kind("aws_lb_listener_rule", "elasticloadbalancing", "listener-rule/app/[^/]+/[^/]+/[^/]+/([^/]+)", (_, arn) => ["elbv2", "describe-rules", "--rule-arns", arn, "--query", first("Rules", "name: RuleArn")]),
  kind("aws_s3_bucket", "s3", "([^/]+)", ([name = ""]) => ["s3api", "head-bucket", "--bucket", name, "--query", EXISTS]),
  kind("aws_secretsmanager_secret", "secretsmanager", "secret:(.+)", (_, arn) => ["secretsmanager", "describe-secret", "--secret-id", arn, "--query", "{name: Name, deletedAt: DeletedDate}"]),
  kind("aws_sfn_state_machine", "states", "stateMachine:([^:]+)", (_, arn) => ["stepfunctions", "describe-state-machine", "--state-machine-arn", arn, "--query", "{name: name, state: status}"]),
  kind("aws_sns_topic", "sns", "([^:]+)", (_, arn) => ["sns", "get-topic-attributes", "--topic-arn", arn, "--query", EXISTS]),
  kind("aws_sqs_queue", "sqs", "([^:]+)", ([name = ""]) => ["sqs", "get-queue-url", "--queue-name", name, "--query", EXISTS]),
];

const GONE: ReadonlySet<string> = new Set(["deleting", "deleted", "delete_in_progress", "inactive", "shutting-down", "terminated"]);

export const isGone = (state: string): boolean => GONE.has(state.toLowerCase());

export const isNotFound = (stderr: string): boolean => /\([\w.]*(NotFound|NoSuch|DoesNotExist|NonExistent)\w*\)|\(404\)|unable to describe task definition/i.test(stderr);
