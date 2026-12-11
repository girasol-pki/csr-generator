import type { CertificateSummary, PrivateKeySummary } from "@/pfx/pfx-inputs";

export const A_FINGERPRINT = "3213f45e8691411ece90187a51fd3f86d35d98fca70d311fd7895c280541436c";
export const ANOTHER_FINGERPRINT = "9a07c1d24b6e0f83a5c2971e4d08b3f6c1a92e57d40b8f6e3c2a1d9075b4e2b0";

// 07/12/2026 – 07/12/2027, en segundos Unix.
export const NOT_BEFORE = 1_796_601_600;
export const NOT_AFTER = 1_828_137_600;

export const aCertificateSummary = (overrides: Partial<CertificateSummary> = {}): CertificateSummary => ({
	fileName: "mi-empresa.cer",
	encoding: "PEM",
	commonName: "Planillas - EMPRESA DE EJEMPLO S.A.C.",
	organization: "EMPRESA DE EJEMPLO S.A.C.",
	ruc: "20605042512",
	issuer: "FirmEasy",
	notBefore: NOT_BEFORE,
	notAfter: NOT_AFTER,
	publicKeySha256: A_FINGERPRINT,
	...overrides,
});

export const aPrivateKeySummary = (overrides: Partial<PrivateKeySummary> = {}): PrivateKeySummary => ({
	fileName: "20261207153012-private.key",
	encoding: "PEM",
	algorithm: "RSA 2048",
	publicKeySha256: A_FINGERPRINT,
	...overrides,
});
