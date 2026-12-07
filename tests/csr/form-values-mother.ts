import type { FormValues } from "@/csr/subject-form";

export const A_VALID_RUC = "20605042512";

export const aFormValues = (overrides: Partial<FormValues> = {}): FormValues => ({
	profile: "automatedAgent",
	country: "PE",
	region: "LIMA",
	province: "LIMA",
	district: "MIRAFLORES",
	street: "AV. EJEMPLO 123",
	email: "agente@example.com",
	organization: "EMPRESA DE EJEMPLO S.A.C.",
	ruc: A_VALID_RUC,
	area: "TECNOLOGÍA",
	commonName: "Facturación - EMPRESA DE EJEMPLO S.A.C.",
	modulusLength: "2048",
	pkcs11Enabled: false,
	driverPath: "",
	slotId: "",
	pin: "",
	keyLabel: "firmeasy-key",
	...overrides,
});

export const anElectronicBillingFormValues = (overrides: Partial<FormValues> = {}): FormValues =>
	aFormValues({ profile: "electronicBilling", commonName: "", ...overrides });

export const aPKCS11FormValues = (overrides: Partial<FormValues> = {}): FormValues =>
	aFormValues({
		pkcs11Enabled: true,
		driverPath: "C:\\Windows\\System32\\token.dll",
		slotId: "1",
		pin: "1234",
		...overrides,
	});
