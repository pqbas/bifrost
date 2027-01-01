import { attr, bool, list, num, raw, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { DEFAULT_SUBNET_IDS, securityGroup, securityGroupId } from "#server/features/terraform/domain/aws/network.js";
import { fittedName, tags } from "#server/features/terraform/domain/aws/resources.js";
import { interp, ref, resource, settings } from "#server/features/terraform/domain/topology.js";
import { AwsBlockTerraform, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

export const POSTGRES_PORT = 5432;
export const RDS_IDENTIFIER_MAX = 63;

class RdsTerraform extends AwsBlockTerraform {
  override readonly privateNetwork = true;

  resources(_t: Topology, db: NamedNode): Item[] {
    const s = settings.rds(db);
    return [
      ...securityGroup(db, false),
      resource("aws_db_subnet_group", db, [attr("name", str(db.resourceName)), attr("subnet_ids", DEFAULT_SUBNET_IDS), tags(db.resourceName)]),
      resource("aws_db_instance", db, [
        attr("identifier", fittedName(db, RDS_IDENTIFIER_MAX)),
        attr("engine", str("postgres")),
        attr("engine_version", str(s.engineVersion)),
        attr("instance_class", str(s.instanceClass)),
        attr("allocated_storage", num(s.allocatedStorageGb)),
        attr("storage_type", str("gp3")),
        attr("db_name", str(s.databaseName)),
        attr("username", str(s.masterUsername)),
        attr("manage_master_user_password", bool(true)),
        attr("port", num(POSTGRES_PORT)),
        attr("db_subnet_group_name", ref("aws_db_subnet_group", db, "name")),
        attr("vpc_security_group_ids", list([securityGroupId(db)])),
        attr("publicly_accessible", bool(false)),
        attr("multi_az", bool(false)),
        attr("backup_retention_period", raw("0")),
        attr("skip_final_snapshot", bool(true)),
        attr("deletion_protection", bool(false)),
        attr("apply_immediately", bool(true)),
      ]),
    ];
  }

  outputs(n: NamedNode): Output[] {
    return [
      { suffix: "endpoint", value: ref("aws_db_instance", n, "address"), description: `Host of ${n.label}` },
      { suffix: "secret_arn", value: ref("aws_db_instance", n, "master_user_secret[0].secret_arn"), description: `Secrets Manager ARN with the master credentials of ${n.label}` },
    ];
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`ReadSecretOf${statementIdOf(to)}`, ["secretsmanager:GetSecretValue"], [ref("aws_db_instance", to, "master_user_secret[0].secret_arn")])],
      env: [
        [`${to.envPrefix}_DB_HOST`, ref("aws_db_instance", to, "address")],
        [`${to.envPrefix}_DB_PORT`, str(interp("aws_db_instance", to, "port"))],
        [`${to.envPrefix}_DB_NAME`, ref("aws_db_instance", to, "db_name")],
        [`${to.envPrefix}_DB_SECRET_ARN`, ref("aws_db_instance", to, "master_user_secret[0].secret_arn")],
      ],
      port: POSTGRES_PORT,
      summary: `port ${POSTGRES_PORT} from the caller's security group + read of the master secret + connection env vars`,
    };
  }

  override securityGroup(): boolean {
    return true;
  }
}

export const rdsTerraform = new RdsTerraform();
