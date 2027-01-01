export const receiverOnlyReason = (label: string): string =>
  `${label} doesn't call other services. Draw the arrow from a Lambda, EC2 or Fargate to it.`;
