export const PROFILES = ["automatedAgent", "electronicBilling"] as const;

export type Profile = (typeof PROFILES)[number];

export const PROFILE_LABELS: Record<Profile, string> = {
	automatedAgent: "Agente automatizado",
	electronicBilling: "Facturación electrónica",
};
