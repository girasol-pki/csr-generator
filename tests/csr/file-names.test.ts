import { describe, expect, it } from "vitest";
import { csrFileStemOf } from "@/csr/file-names";
import { A_VALID_RUC } from "./form-values-mother";

const GENERATED_AT = new Date(2026, 11, 7, 15, 30, 12);

const anAgent = (commonName: string) => ({ profile: "automatedAgent", ruc: A_VALID_RUC, commonName }) as const;

describe("csrFileStemOf", () => {
	it("names an automated agent pair after its RUC, the system and the generation date", () => {
		expect(csrFileStemOf(anAgent("Planillas - Mi Empresa S.A.C."), GENERATED_AT)).toBe(
			"20605042512-agente-planillas-mi-empresa-sac-20261207",
		);
	});

	it("leaves the system out in electronic billing, where the CN is the company name", () => {
		const subject = { profile: "electronicBilling", ruc: A_VALID_RUC, commonName: "Mi Empresa S.A.C." } as const;

		expect(csrFileStemOf(subject, GENERATED_AT)).toBe("20605042512-facturacion-20261207");
	});

	it("shortens a long system name at a whole word", () => {
		const stem = csrFileStemOf(anAgent("Conciliación bancaria automática de Mi Empresa"), GENERATED_AT);

		expect(stem).toBe("20605042512-agente-conciliacion-bancaria-20261207");
	});

	it("cuts a single long word at 30 characters", () => {
		const stem = csrFileStemOf(anAgent("Superintegradordefacturacionelectronica"), GENERATED_AT);

		expect(stem).toBe("20605042512-agente-superintegradordefacturacionel-20261207");
	});

	it("keeps only characters every file system accepts", () => {
		const stem = csrFileStemOf(anAgent('Robot: "Ñandú" / Pagos <v2>'), GENERATED_AT);

		expect(stem).toBe("20605042512-agente-robot-nandu-pagos-v2-20261207");
	});

	it("skips a system name with no usable characters", () => {
		const stem = csrFileStemOf(anAgent("¿?"), GENERATED_AT);

		expect(stem).toBe("20605042512-agente-20261207");
	});
});
