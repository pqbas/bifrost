import type { ReactElement } from "react";
import { CLOUD_IDS, CLOUD_PROVIDERS, type CloudProvider } from "@bifrost/shared";

export function WelcomeStep({ clouds, onChange }: { clouds: readonly CloudProvider[]; onChange: (clouds: CloudProvider[]) => void }): ReactElement {
  const toggle = (cloud: CloudProvider): void => onChange(CLOUD_IDS.filter((id) => clouds.includes(id) !== (id === cloud)));
  return (
    <>
      <p className="dialog-text">Draw your cloud architecture, deploy it and watch it live, all on one diagram.</p>
      <p className="dialog-hint">You can design diagrams without any setup.</p>
      <fieldset className="setup-clouds">
        <legend>Which clouds do you use?</legend>
        {CLOUD_IDS.map((cloud) => (
          <label key={`setup-cloud:${cloud}`}>
            <input type="checkbox" checked={clouds.includes(cloud)} onChange={() => toggle(cloud)} data-testid={`setup-cloud-${cloud}`} /> {CLOUD_PROVIDERS[cloud].label}
          </label>
        ))}
      </fieldset>
    </>
  );
}
