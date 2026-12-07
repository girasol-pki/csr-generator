import { describe, expect, it } from "vitest";
import { parseInvokeError } from "@/csr/invoke-error";

describe("parseInvokeError", () => {
	it("shows a backend state error on the province field", () => {
		const failure = parseInvokeError({ kind: "field", field: "state", message: "Muy largo" }, "automatedAgent");

		expect(failure).toEqual({ kind: "field", field: "province", message: "Muy largo" });
	});

	it("shows the RUC and area OU errors on their fields", () => {
		const document = parseInvokeError({ kind: "field", field: "organizationDocument", message: "x" }, "automatedAgent");
		const area = parseInvokeError({ kind: "field", field: "organizationArea", message: "y" }, "automatedAgent");

		expect(document).toEqual({ kind: "field", field: "ruc", message: "x" });
		expect(area).toEqual({ kind: "field", field: "area", message: "y" });
	});

	it("shows a CN error on the system name for an automated agent", () => {
		const failure = parseInvokeError({ kind: "field", field: "commonName", message: "x" }, "automatedAgent");

		expect(failure).toEqual({ kind: "field", field: "commonName", message: "x" });
	});

	it("shows a CN error on the organization name in electronic billing, where they are the same", () => {
		const failure = parseInvokeError({ kind: "field", field: "commonName", message: "x" }, "electronicBilling");

		expect(failure).toEqual({ kind: "field", field: "organization", message: "x" });
	});

	it("keeps general backend errors as they are", () => {
		const failure = parseInvokeError({ kind: "general", message: "Token no disponible" }, "automatedAgent");

		expect(failure).toEqual({ kind: "general", message: "Token no disponible" });
	});

	it("uses the text when Tauri rejects with a string", () => {
		expect(parseInvokeError("invalid args", "automatedAgent")).toEqual({ kind: "general", message: "invalid args" });
	});

	it("uses the message of a thrown Error", () => {
		expect(parseInvokeError(new Error("respuesta inválida"), "automatedAgent")).toEqual({
			kind: "general",
			message: "respuesta inválida",
		});
	});

	it("falls back to a generic message for anything else, including unknown fields", () => {
		const unknown = { kind: "general", message: "Error desconocido" };

		expect(parseInvokeError({ kind: "field", field: "serialNumber", message: "x" }, "automatedAgent")).toEqual(unknown);
		expect(parseInvokeError(undefined, "automatedAgent")).toEqual(unknown);
	});
});
