import { z } from "zod";
import type { Profile } from "./profile";
import type { FormValues } from "./subject-form";

const backendFieldSchema = z.enum([
	"country",
	"state",
	"locality",
	"street",
	"email",
	"commonName",
	"organizationDocument",
	"organizationArea",
	"organization",
	"modulusLength",
	"driverPath",
	"slotId",
	"pin",
]);

type BackendField = z.infer<typeof backendFieldSchema>;

// "state" es región y provincia concatenadas: el error se muestra en provincia. En facturación
// electrónica el CN es la razón social.
const formFieldOf = (field: BackendField, profile: Profile): keyof FormValues => {
	switch (field) {
		case "state":
			return "province";
		case "locality":
			return "district";
		case "organizationDocument":
			return "ruc";
		case "organizationArea":
			return "area";
		case "commonName":
			return profile === "electronicBilling" ? "organization" : "commonName";
		default:
			return field;
	}
};

const generationErrorSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("field"), field: backendFieldSchema, message: z.string() }),
	z.object({ kind: z.literal("general"), message: z.string() }),
]);

export type InvokeFailure =
	| { kind: "field"; field: keyof FormValues; message: string }
	| { kind: "general"; message: string };

// Los comandos rechazan con GenerationError; Tauri rechaza con un string si falla antes (p. ej. al deserializar).
export function parseInvokeError(error: unknown, profile: Profile): InvokeFailure {
	const parsed = generationErrorSchema.safeParse(error);
	if (parsed.success) {
		const failure = parsed.data;
		return failure.kind === "field"
			? { kind: "field", field: formFieldOf(failure.field, profile), message: failure.message }
			: failure;
	}
	if (typeof error === "string") {
		return { kind: "general", message: error };
	}
	if (error instanceof Error) {
		return { kind: "general", message: error.message };
	}
	return { kind: "general", message: "Error desconocido" };
}
