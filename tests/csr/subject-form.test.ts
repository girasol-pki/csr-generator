import { describe, expect, it } from "vitest";
import {
	characterCount,
	commonNameIsOrganizationName,
	csrParamsOf,
	type FormValues,
	fieldsToRevalidate,
	formSchema,
	isValidRuc,
	pkcs11ParamsOf,
	SYSTEM_NAME_HINT,
} from "@/csr/subject-form";
import { A_VALID_RUC, aFormValues, anElectronicBillingFormValues, aPKCS11FormValues } from "./form-values-mother";

const errorsOf = (values: FormValues, field: keyof FormValues) =>
	formSchema
		.safeParse(values)
		.error?.issues.filter((issue) => issue.path[0] === field)
		.map((issue) => issue.message) ?? [];

const neverInvalid = () => false;

describe("characterCount", () => {
	it("counts code points, not UTF-16 units", () => {
		expect(characterCount("😀")).toBe(1);
	});
});

describe("isValidRuc", () => {
	it("accepts a RUC whose last digit is the SUNAT check digit", () => {
		expect(isValidRuc(A_VALID_RUC)).toBe(true);
	});

	it("rejects a RUC with a wrong check digit", () => {
		expect(isValidRuc("20605042513")).toBe(false);
	});
});

describe("commonNameIsOrganizationName", () => {
	it("ignores case, accents, spacing and punctuation", () => {
		expect(commonNameIsOrganizationName("GIRASOL PE SRL", "Girasol P.E. S.R.L.")).toBe(true);
	});

	it("allows a name that includes the organization name", () => {
		expect(commonNameIsOrganizationName("Facturación - Girasol P.E. S.R.L.", "Girasol P.E. S.R.L.")).toBe(false);
	});
});

describe("formSchema", () => {
	it("accepts a complete automated agent subject", () => {
		expect(formSchema.safeParse(aFormValues()).success).toBe(true);
	});

	it("collapses inner whitespace and trims", () => {
		const parsed = formSchema.parse(aFormValues({ organization: "  EMPRESA   DE  EJEMPLO  " }));

		expect(parsed.organization).toBe("EMPRESA DE EJEMPLO");
	});

	it("requires the subject fields", () => {
		expect(errorsOf(aFormValues({ area: "   " }), "area")).toEqual(["Este campo es requerido"]);
	});

	it("rejects an organization over 128 characters and says by how much", () => {
		expect(errorsOf(aFormValues({ organization: "O".repeat(129) }), "organization")).toEqual([
			"Máximo 128 caracteres (tienes 129)",
		]);
	});

	it("limits the area to the 80 characters the request accepts", () => {
		expect(errorsOf(aFormValues({ area: "A".repeat(80) }), "area")).toEqual([]);
		expect(errorsOf(aFormValues({ area: "A".repeat(81) }), "area")).toEqual(["Máximo 80 caracteres (tienes 81)"]);
	});

	it("counts after NFC, so a decomposed Ñ is one character", () => {
		const decomposedEnye = "N\u0303";

		expect(errorsOf(aFormValues({ organization: decomposedEnye.repeat(128) }), "organization")).toEqual([]);
	});

	it("allows a street of up to 256 characters", () => {
		expect(errorsOf(aFormValues({ street: "S".repeat(256) }), "street")).toEqual([]);
		expect(errorsOf(aFormValues({ street: "S".repeat(257) }), "street")).toHaveLength(1);
	});

	it("limits region and province together, reported on province", () => {
		const values = aFormValues({ region: "R".repeat(64), province: "P".repeat(64) });

		expect(errorsOf(values, "province")).toEqual(["Región y provincia juntas: máximo 128 caracteres (tienen 129)"]);
	});

	it("rejects a hyphen in the region, where it would split ST in the wrong place", () => {
		expect(errorsOf(aFormValues({ region: "Lima-Norte" }), "region")).toEqual(["La región no puede llevar guion"]);
	});

	it("rejects a hyphen in the region in electronic billing too", () => {
		expect(errorsOf(anElectronicBillingFormValues({ region: "Lima-Norte" }), "region")).toEqual([
			"La región no puede llevar guion",
		]);
	});

	it("allows a hyphen in the province", () => {
		expect(errorsOf(aFormValues({ province: "Daniel Alcides Carrión-Norte" }), "province")).toEqual([]);
	});

	it("rejects an invalid email", () => {
		expect(errorsOf(aFormValues({ email: "agente@" }), "email")).toEqual(["El email ingresado no es válido"]);
	});

	it("asks for the 11 digits of the RUC", () => {
		expect(errorsOf(aFormValues({ ruc: "2060504251" }), "ruc")).toEqual([
			"El RUC debe tener 11 dígitos.",
			"El RUC no es válido. Revisa que esté bien escrito.",
		]);
	});

	it("rejects a RUC with a wrong check digit", () => {
		expect(errorsOf(aFormValues({ ruc: "20605042513" }), "ruc")).toEqual([
			"El RUC no es válido. Revisa que esté bien escrito.",
		]);
	});

	it("requires the system name of an automated agent", () => {
		expect(errorsOf(aFormValues({ commonName: "   " }), "commonName")).toEqual(["Este campo es requerido"]);
	});

	it("rejects a system name that is only the organization name", () => {
		const values = aFormValues({ organization: "Girasol P.E. S.R.L.", commonName: "GIRASOL PE SRL" });

		expect(errorsOf(values, "commonName")).toEqual([SYSTEM_NAME_HINT]);
	});

	it("does not ask for a system name in electronic billing", () => {
		expect(formSchema.safeParse(anElectronicBillingFormValues()).success).toBe(true);
	});

	it("rejects a key size other than 2048 or 3072", () => {
		expect(errorsOf(aFormValues({ modulusLength: "4096" }), "modulusLength")).toEqual([
			"El tamaño de clave debe ser 2048 o 3072",
		]);
	});

	it("ignores the token fields when PKCS#11 is off", () => {
		expect(formSchema.safeParse(aFormValues({ pin: "" })).success).toBe(true);
	});

	it("requires driver, slot, PIN and key label when PKCS#11 is on", () => {
		const values = aPKCS11FormValues({ driverPath: "", slotId: "", pin: "", keyLabel: "  " });

		expect(errorsOf(values, "driverPath")).toEqual(["Selecciona un driver PKCS#11"]);
		expect(errorsOf(values, "slotId")).toEqual(["Selecciona un slot"]);
		expect(errorsOf(values, "pin")).toEqual(["Ingresa el PIN del token"]);
		expect(errorsOf(values, "keyLabel")).toEqual(["Ingresa una etiqueta para la llave"]);
	});
});

describe("fieldsToRevalidate", () => {
	it("revalidates a field as soon as it goes over its limit", () => {
		expect(fieldsToRevalidate("organization", { organization: "O".repeat(129) }, neverInvalid)).toEqual([
			"organization",
		]);
	});

	it("leaves a valid field alone while typing", () => {
		expect(fieldsToRevalidate("organization", { organization: "EMPRESA" }, neverInvalid)).toEqual([]);
	});

	it("revalidates a field that already shows an error, so the error clears once fixed", () => {
		const isInvalid = (field: string) => field === "organization";

		expect(fieldsToRevalidate("organization", { organization: "EMPRESA" }, isInvalid)).toEqual(["organization"]);
	});

	it("revalidates province when typing in region pushes the combined state over the limit", () => {
		const values = { region: "R".repeat(100), province: "P".repeat(28) };

		expect(fieldsToRevalidate("region", values, neverInvalid)).toEqual(["province"]);
	});
});

describe("csrParamsOf", () => {
	it("builds the automated agent DN as the CA emits it", () => {
		const params = csrParamsOf(aFormValues({ region: "LIMA", province: "CAÑETE" }));

		expect(params).toEqual({
			country: "PE",
			state: "LIMA-CAÑETE",
			locality: "MIRAFLORES",
			street: "AV. EJEMPLO 123",
			email: "agente@example.com",
			commonName: "Facturación - EMPRESA DE EJEMPLO S.A.C.",
			organizationDocument: `RUC-${A_VALID_RUC}`,
			organizationArea: "Área-TECNOLOGÍA",
			organization: "EMPRESA DE EJEMPLO S.A.C.",
			modulusLength: 2048,
		});
	});

	it("uses the organization name as CN, the bare RUC and an unaccented Area- in electronic billing", () => {
		const params = csrParamsOf(anElectronicBillingFormValues({ commonName: "ignorado" }));

		expect(params.commonName).toBe("EMPRESA DE EJEMPLO S.A.C.");
		expect(params.organizationDocument).toBe(A_VALID_RUC);
		expect(params.organizationArea).toBe("Area-TECNOLOGÍA");
	});
});

describe("pkcs11ParamsOf", () => {
	it("sends the slot as a number and the key label trimmed", () => {
		const params = pkcs11ParamsOf(aPKCS11FormValues({ slotId: "3", keyLabel: "  mi-llave " }));

		expect(params.slotId).toBe(3);
		expect(params.keyLabel).toBe("mi-llave");
	});
});
