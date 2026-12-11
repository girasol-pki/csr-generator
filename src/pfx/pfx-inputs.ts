import { z } from "zod";

const publicKeySha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const encodingSchema = z.enum(["PEM", "DER"]);

export const certificateSummarySchema = z.object({
	fileName: z.string(),
	encoding: encodingSchema,
	commonName: z.string().nullable(),
	organization: z.string().nullable(),
	ruc: z.string().nullable(),
	issuer: z.string().nullable(),
	notBefore: z.number().int(),
	notAfter: z.number().int(),
	publicKeySha256: publicKeySha256Schema,
});

export type CertificateSummary = z.infer<typeof certificateSummarySchema>;

export const privateKeySummarySchema = z.object({
	fileName: z.string(),
	encoding: encodingSchema,
	algorithm: z.string(),
	publicKeySha256: publicKeySha256Schema,
});

export type PrivateKeySummary = z.infer<typeof privateKeySummarySchema>;

const inputKindSchema = z.enum(["certificate", "privateKey"]);

export type PfxInputKind = z.infer<typeof inputKindSchema>;

export const droppedInputSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("certificate"), summary: certificateSummarySchema }),
	z.object({ kind: z.literal("privateKey"), summary: privateKeySummarySchema }),
	z.object({ kind: z.literal("error"), target: inputKindSchema.nullable(), message: z.string() }),
]);

export type DroppedInput = z.infer<typeof droppedInputSchema>;

export type InputSlot<Summary> =
	| { status: "empty" }
	| { status: "loaded"; summary: Summary }
	| { status: "failed"; message: string };

export const EMPTY_SLOT = { status: "empty" } as const;

export type Pairing = "incomplete" | "matching" | "mismatched";

export function pairingOf(
	certificate: InputSlot<CertificateSummary>,
	privateKey: InputSlot<PrivateKeySummary>,
): Pairing {
	if (certificate.status !== "loaded" || privateKey.status !== "loaded") {
		return "incomplete";
	}
	return certificate.summary.publicKeySha256 === privateKey.summary.publicKeySha256 ? "matching" : "mismatched";
}

export type Validity = "valid" | "expired" | "notYetValid";

export function validityOf(certificate: CertificateSummary, now: Date): Validity {
	const seconds = now.getTime() / 1000;
	if (seconds < certificate.notBefore) {
		return "notYetValid";
	}
	return seconds > certificate.notAfter ? "expired" : "valid";
}

const invokeErrorSchema = z.object({ message: z.string() });

// Los comandos rechazan con GenerationError; Tauri rechaza con un string si falla antes (p. ej. al deserializar).
export function invokeErrorMessage(error: unknown): string {
	const parsed = invokeErrorSchema.safeParse(error);
	if (parsed.success) {
		return parsed.data.message;
	}
	return typeof error === "string" ? error : "Error desconocido";
}
