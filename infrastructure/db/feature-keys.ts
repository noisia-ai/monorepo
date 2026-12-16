export const featureKeys = ["onboarding","questions","studies","connectors","search"] as const;
export type Feature = typeof featureKeys[number];
export const defaultEnabled = (key:Feature) => featureKeys.includes(key);
