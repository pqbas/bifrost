import type { ReactElement } from "react";
import { AWS_REGIONS, maskAccount } from "@bifrost/shared";
import { NoticeSlot } from "../../notices/Notices";
import { noticeId } from "../../notices/store";
import { isLocked } from "../target-cloud";
import { Identity, LOCKED_HINT, Select, withCurrent, type TargetSectionProps } from "../target-parts";
import { otherAwsAccount } from "./target";

export function AwsTargetSection({ store, state, status }: TargetSectionProps): ReactElement {
  const { settings } = status;
  const busy = status.busy || state.pending;
  const locked = isLocked(status, "aws");
  const other = otherAwsAccount(state, status);
  return (
    <section className="dp-target" aria-label="AWS" data-testid="deploy-target-aws">
      <h3 className="dp-target-title">AWS</h3>
      <dl className="dp-confirm-table" data-testid="deploy-confirm">
        <dt>Account</dt>
        <dd data-testid="deploy-confirm-account">
          <Identity identity={state.identities.aws} onCheck={() => store.verify("aws")}>
            {({ account }) => maskAccount(account)}
          </Identity>
        </dd>
        <dt>Profile</dt>
        <dd>
          <Select
            label="AWS profile"
            value={settings.profile}
            values={withCurrent(state.profiles, settings.profile)}
            disabled={busy}
            testId="deploy-profile"
            onChange={(profile) => store.updateSettings({ ...settings, profile })}
          />
        </dd>
        <dt>Region</dt>
        <dd>
          <Select
            label="AWS region"
            value={settings.region}
            values={withCurrent(AWS_REGIONS, settings.region)}
            disabled={busy || locked}
            hint={locked ? LOCKED_HINT : undefined}
            testId="deploy-region"
            onChange={(region) => store.updateSettings({ ...settings, region })}
          />
        </dd>
      </dl>
      <NoticeSlot id={noticeId("aws-profiles", store.projectId)} />
      {other && <p className="dp-confirm-warn">This project's resources are in account {maskAccount(other)}. Choose a profile for that account.</p>}
    </section>
  );
}
