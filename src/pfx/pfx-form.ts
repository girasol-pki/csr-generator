import { z } from "zod";

export const PFX_FORMATS = ["compatible", "modern"] as const;

export type PfxFormat = (typeof PFX_FORMATS)[number];

export const PFX_FORMAT_OPTIONS: Record<PfxFormat, { label: string; badge: string; description: string }> = {
	compatible: {
		label: "Compatibilidad",
		badge: "Recomendado",
		description: "3DES y MAC SHA-1. Lo abren Windows, Java y los firmadores antiguos.",
	},
	modern: {
		label: "Moderno",
		badge: "AES-256",
		description: "AES-256 y MAC SHA-256. Algunos firmadores antiguos no lo abren.",
	},
};

// Igual que en Rust: se cuentan caracteres, no bytes.
export const MIN_PASSWORD_CHARS = 10;

const characterCount = (value: string) => [...value].length;

const passwordsSchema = z.object({ password: z.string(), confirmation: z.string() });

export const pfxFormSchema = z
	.object({
		password: z
			.string()
			.min(1, "Escribe una contraseña")
			.superRefine((value, ctx) => {
				const count = characterCount(value);
				if (count > 0 && count < MIN_PASSWORD_CHARS) {
					ctx.addIssue({ code: "custom", message: `Mínimo ${MIN_PASSWORD_CHARS} caracteres (tiene ${count})` });
				}
			}),
		confirmation: z.string().min(1, "Repite la contraseña"),
		format: z.enum(PFX_FORMATS),
	})
	.refine((values) => values.password === values.confirmation, {
		path: ["confirmation"],
		message: "Las contraseñas no coinciden",
		// Se compara aunque la contraseña sea corta: los dos avisos son independientes.
		when: (payload) => passwordsSchema.safeParse(payload.value).success,
	});

export type PfxFormValues = z.infer<typeof pfxFormSchema>;

export const PFX_FORM_DEFAULTS: PfxFormValues = { password: "", confirmation: "", format: "compatible" };

export function pfxFileNameOf(certificateFileName: string): string {
	const extension = certificateFileName.lastIndexOf(".");
	const stem = (extension > 0 ? certificateFileName.slice(0, extension) : certificateFileName).trim();
	return `${stem || "certificado"}.pfx`;
}
