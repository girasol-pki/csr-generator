import { describe, expect, it } from "vitest";
import { PFX_FORM_DEFAULTS, type PfxFormValues, pfxFileNameOf, pfxFormSchema } from "@/pfx/pfx-form";

const A_PASSWORD = "contraseña-segura";

const aPfxFormValues = (overrides: Partial<PfxFormValues> = {}): PfxFormValues => ({
	...PFX_FORM_DEFAULTS,
	password: A_PASSWORD,
	confirmation: A_PASSWORD,
	...overrides,
});

const errorsOf = (values: PfxFormValues, field: keyof PfxFormValues) =>
	pfxFormSchema
		.safeParse(values)
		.error?.issues.filter((issue) => issue.path[0] === field)
		.map((issue) => issue.message) ?? [];

describe("pfxFormSchema", () => {
	it("accepts matching passwords of at least 10 characters", () => {
		expect(pfxFormSchema.safeParse(aPfxFormValues()).success).toBe(true);
	});

	it("uses the compatible format unless the modern one is chosen", () => {
		expect(PFX_FORM_DEFAULTS.format).toBe("compatible");
	});

	it("asks for a password when it is empty", () => {
		expect(errorsOf(aPfxFormValues({ password: "", confirmation: "" }), "password")).toEqual([
			"Escribe una contraseña",
		]);
	});

	it("says how many characters a short password has", () => {
		const values = aPfxFormValues({ password: "corta", confirmation: "corta" });

		expect(errorsOf(values, "password")).toEqual(["Mínimo 10 caracteres (tiene 5)"]);
	});

	it("counts characters, not UTF-16 units", () => {
		const password = "🔑🔑🔑🔑🔑";

		expect(errorsOf(aPfxFormValues({ password, confirmation: password }), "password")).toEqual([
			"Mínimo 10 caracteres (tiene 5)",
		]);
	});

	it("reports different passwords on the confirmation", () => {
		expect(errorsOf(aPfxFormValues({ confirmation: "otra-contraseña" }), "confirmation")).toEqual([
			"Las contraseñas no coinciden",
		]);
	});

	it("reports different passwords even when the password is too short", () => {
		const values = aPfxFormValues({ password: "corta", confirmation: "distinta" });

		expect(errorsOf(values, "confirmation")).toEqual(["Las contraseñas no coinciden"]);
	});

	it("asks to repeat the password when the confirmation is empty", () => {
		expect(errorsOf(aPfxFormValues({ confirmation: "" }), "confirmation")).toContain("Repite la contraseña");
	});
});

describe("pfxFileNameOf", () => {
	it("names the PFX after the certificate file", () => {
		expect(pfxFileNameOf("mi-empresa.cer")).toBe("mi-empresa.pfx");
	});

	it("keeps the dots inside the name", () => {
		expect(pfxFileNameOf("mi.empresa.s.a.c.crt")).toBe("mi.empresa.s.a.c.pfx");
	});

	it("adds the extension to a certificate file without one", () => {
		expect(pfxFileNameOf("certificado-firmeasy")).toBe("certificado-firmeasy.pfx");
	});

	it("uses a generic name when the certificate file has none", () => {
		expect(pfxFileNameOf("")).toBe("certificado.pfx");
	});
});
