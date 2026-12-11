import { describe, expect, it } from "vitest";
import { droppedInputSchema, EMPTY_SLOT, invokeErrorMessage, pairingOf, validityOf } from "@/pfx/pfx-inputs";
import {
	ANOTHER_FINGERPRINT,
	aCertificateSummary,
	aPrivateKeySummary,
	NOT_AFTER,
	NOT_BEFORE,
} from "./pfx-summary-mother";

const loaded = <Summary>(summary: Summary) => ({ status: "loaded", summary }) as const;
const atSecond = (unixSeconds: number) => new Date(unixSeconds * 1000);

describe("pairingOf", () => {
	it("is incomplete until both files are loaded", () => {
		expect(pairingOf(loaded(aCertificateSummary()), EMPTY_SLOT)).toBe("incomplete");
		expect(pairingOf(EMPTY_SLOT, loaded(aPrivateKeySummary()))).toBe("incomplete");
	});

	it("is incomplete when one of the files could not be read", () => {
		const failed = { status: "failed", message: "El archivo no es una llave privada." } as const;

		expect(pairingOf(loaded(aCertificateSummary()), failed)).toBe("incomplete");
	});

	it("matches when the key has the certificate public key fingerprint", () => {
		expect(pairingOf(loaded(aCertificateSummary()), loaded(aPrivateKeySummary()))).toBe("matching");
	});

	it("does not match a key with another fingerprint", () => {
		const anotherKey = aPrivateKeySummary({ publicKeySha256: ANOTHER_FINGERPRINT });

		expect(pairingOf(loaded(aCertificateSummary()), loaded(anotherKey))).toBe("mismatched");
	});
});

describe("validityOf", () => {
	it("is valid between its dates, both included", () => {
		expect(validityOf(aCertificateSummary(), atSecond(NOT_BEFORE))).toBe("valid");
		expect(validityOf(aCertificateSummary(), atSecond(NOT_AFTER))).toBe("valid");
	});

	it("is expired after its end date", () => {
		expect(validityOf(aCertificateSummary(), atSecond(NOT_AFTER + 1))).toBe("expired");
	});

	it("is not yet valid before its start date", () => {
		expect(validityOf(aCertificateSummary(), atSecond(NOT_BEFORE - 1))).toBe("notYetValid");
	});
});

describe("droppedInputSchema", () => {
	it("reads a dropped certificate as Rust sends it", () => {
		const payload = { kind: "certificate", summary: { ...aCertificateSummary(), organization: null } };

		expect(droppedInputSchema.parse(payload)).toEqual(payload);
	});

	it("reads an error that could not be assigned to either file", () => {
		const payload = { kind: "error", target: null, message: "El archivo no es un certificado ni una llave privada" };

		expect(droppedInputSchema.parse(payload)).toEqual(payload);
	});

	it("rejects a fingerprint that is not 64 lowercase hex characters", () => {
		const payload = { kind: "privateKey", summary: aPrivateKeySummary({ publicKeySha256: "ABC" }) };

		expect(droppedInputSchema.safeParse(payload).success).toBe(false);
	});
});

describe("invokeErrorMessage", () => {
	it("uses the message of the command error", () => {
		expect(invokeErrorMessage({ kind: "general", message: "La llave no corresponde al certificado" })).toBe(
			"La llave no corresponde al certificado",
		);
	});

	it("uses the text Tauri rejects with before reaching the command", () => {
		expect(invokeErrorMessage("invalid args `format`")).toBe("invalid args `format`");
	});

	it("falls back to a generic message", () => {
		expect(invokeErrorMessage(42)).toBe("Error desconocido");
	});
});
