import { z } from "zod";
import { PROFILES, type Profile } from "./profile";

// El DN que emite la CA para cada perfil, en el mismo orden.
export type CSRGenerationParams = {
	country: string;
	state: string;
	locality: string;
	street: string;
	email: string;
	commonName: string;
	organizationDocument: string;
	organizationArea: string;
	organization: string;
	modulusLength: number;
};

export type PKCS11CSRGenerationParams = CSRGenerationParams & {
	driverPath: string;
	slotId: number;
	pin: string;
	keyLabel: string;
};

export const SYSTEM_NAME_HINT =
	"Escribe el nombre del software o proceso. Puede incluir la razón social, pero no ser solo eso: por ejemplo, «Facturación - Mi Empresa S.A.C.».";

// Límites y normalización acordados con girasol-ec: se cuentan puntos de código tras NFC
// (no unidades UTF-16 ni bytes) sobre el valor final de cada atributo del subject.
export const characterCount = (value: string) => [...value].length;

export const normalizeSubjectText = (value: string) => value.normalize("NFC").replace(/\s+/g, " ").trim();

const MAX_ATTRIBUTE_LENGTH = 128;

// El perfil de facturación de la CA no admite tildes en el OU del área.
const AREA_PREFIX: Record<Profile, string> = {
	automatedAgent: "Área-",
	electronicBilling: "Area-",
};

export const MAX_CHARS = {
	region: MAX_ATTRIBUTE_LENGTH,
	province: MAX_ATTRIBUTE_LENGTH,
	district: MAX_ATTRIBUTE_LENGTH,
	street: 256,
	email: 255,
	organization: MAX_ATTRIBUTE_LENGTH,
	// Tope del área en la solicitud de girasol-ec; con el prefijo queda dentro de los 128 del OU.
	area: 80,
	commonName: MAX_ATTRIBUTE_LENGTH,
} as const;

export type LimitedField = keyof typeof MAX_CHARS;

export const isLimitedField = (name: string): name is LimitedField => name in MAX_CHARS;

const tooLongMessage = (max: number, count: number) => `Máximo ${max} caracteres (tienes ${count})`;

const withinChars = (max: number) => (value: string, ctx: z.RefinementCtx) => {
	const count = characterCount(value);
	if (count > max) {
		ctx.addIssue({ code: "custom", message: tooLongMessage(max, count) });
	}
};

const subjectText = (max: number) =>
	z
		.string()
		.transform(normalizeSubjectText)
		.pipe(z.string().min(1, "Este campo es requerido").superRefine(withinChars(max)));

const RUC_CHECK_DIGIT_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

// Módulo 11 de SUNAT sobre los diez primeros dígitos, la misma comprobación que hace girasol-ec.
export function isValidRuc(ruc: string): boolean {
	if (!/^\d{11}$/.test(ruc)) {
		return false;
	}
	const sum = RUC_CHECK_DIGIT_WEIGHTS.reduce((total, weight, index) => total + weight * Number(ruc[index]), 0);
	return (11 - (sum % 11)) % 10 === Number(ruc[10]);
}

// Lo que queda de un nombre sin mayúsculas, tildes, espacios ni puntuación: «Girasol P.E. S.R.L.» y
// «GIRASOL PE SRL» son la misma empresa. Es la comparación que usa girasol-ec.
const bareName = (value: string) =>
	value
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, "");

export const commonNameIsOrganizationName = (commonName: string, organization: string) => {
	const bareOrganization = bareName(organization);
	return bareOrganization !== "" && bareName(commonName) === bareOrganization;
};

// El atributo ST del certificado es "región-provincia".
export const stateOf = (region: string, province: string) => `${region}-${province}`;

const isStatePart = (name: LimitedField) => name === "region" || name === "province";

const exceedsFieldLimit = (name: LimitedField, value = "") =>
	characterCount(normalizeSubjectText(value)) > MAX_CHARS[name];

const exceedsStateLimit = (region = "", province = "") =>
	characterCount(stateOf(region, province)) > MAX_ATTRIBUTE_LENGTH;

// Al escribir en `name`: revalida lo que se pasa del límite y lo que ya muestra error, para que el aviso
// aparezca o desaparezca en el acto.
export function fieldsToRevalidate(
	name: LimitedField,
	values: Partial<Record<LimitedField, string>>,
	isInvalid: (field: LimitedField) => boolean,
): LimitedField[] {
	const targets = new Set<LimitedField>();
	if (exceedsFieldLimit(name, values[name]) || isInvalid(name)) {
		targets.add(name);
	}
	if (isStatePart(name) && (exceedsStateLimit(values.region, values.province) || isInvalid("province"))) {
		targets.add("province");
	}
	return [...targets];
}

export const formSchema = z
	.object({
		profile: z.enum(PROFILES),
		country: z.string().length(2),
		// ST es «región-provincia» y se lee partiéndolo en el primer guion: la región no puede llevar uno.
		region: subjectText(MAX_CHARS.region).refine((value) => !value.includes("-"), "La región no puede llevar guion"),
		province: subjectText(MAX_CHARS.province),
		district: subjectText(MAX_CHARS.district),
		street: subjectText(MAX_CHARS.street),
		email: z
			.string()
			.trim()
			.pipe(z.email("El email ingresado no es válido").superRefine(withinChars(MAX_CHARS.email))),
		organization: subjectText(MAX_CHARS.organization),
		ruc: z
			.string()
			.trim()
			.regex(/^\d{11}$/, "El RUC debe tener 11 dígitos.")
			.refine(isValidRuc, "El RUC no es válido. Revisa que esté bien escrito."),
		area: subjectText(MAX_CHARS.area),
		// Solo agente automatizado: en facturación electrónica el CN es la razón social.
		commonName: z.string().transform(normalizeSubjectText),
		modulusLength: z.string().refine((value) => ["2048", "3072"].includes(value), {
			message: "El tamaño de clave debe ser 2048 o 3072",
		}),
		pkcs11Enabled: z.boolean(),
		driverPath: z.string(),
		slotId: z.string(),
		pin: z.string(),
		keyLabel: z.string(),
	})
	.superRefine((values, ctx) => {
		const state = stateOf(values.region, values.province);
		if (characterCount(state) > MAX_ATTRIBUTE_LENGTH) {
			ctx.addIssue({
				code: "custom",
				path: ["province"],
				message: `Región y provincia juntas: máximo ${MAX_ATTRIBUTE_LENGTH} caracteres (tienen ${characterCount(state)})`,
			});
		}

		if (values.profile === "automatedAgent") {
			const count = characterCount(values.commonName);
			if (count === 0) {
				ctx.addIssue({ code: "custom", path: ["commonName"], message: "Este campo es requerido" });
			} else if (count > MAX_CHARS.commonName) {
				ctx.addIssue({ code: "custom", path: ["commonName"], message: tooLongMessage(MAX_CHARS.commonName, count) });
			} else if (commonNameIsOrganizationName(values.commonName, values.organization)) {
				ctx.addIssue({ code: "custom", path: ["commonName"], message: SYSTEM_NAME_HINT });
			}
		}

		if (!values.pkcs11Enabled) {
			return;
		}
		if (!values.driverPath) {
			ctx.addIssue({ code: "custom", path: ["driverPath"], message: "Selecciona un driver PKCS#11" });
		}
		if (!values.slotId) {
			ctx.addIssue({ code: "custom", path: ["slotId"], message: "Selecciona un slot" });
		}
		if (!values.pin) {
			ctx.addIssue({ code: "custom", path: ["pin"], message: "Ingresa el PIN del token" });
		}
		if (!values.keyLabel || values.keyLabel.trim().length === 0) {
			ctx.addIssue({ code: "custom", path: ["keyLabel"], message: "Ingresa una etiqueta para la llave" });
		}
	});

export type FormValues = z.infer<typeof formSchema>;

const PROFILE_SUBJECT: Record<
	Profile,
	(values: FormValues) => Pick<CSRGenerationParams, "commonName" | "organizationDocument">
> = {
	automatedAgent: (values) => ({ commonName: values.commonName, organizationDocument: `RUC-${values.ruc}` }),
	electronicBilling: (values) => ({ commonName: values.organization, organizationDocument: values.ruc }),
};

export const csrParamsOf = (values: FormValues): CSRGenerationParams => ({
	country: values.country,
	state: stateOf(values.region, values.province),
	locality: values.district,
	street: values.street,
	email: values.email,
	...PROFILE_SUBJECT[values.profile](values),
	organizationArea: `${AREA_PREFIX[values.profile]}${values.area}`,
	organization: values.organization,
	modulusLength: Number(values.modulusLength),
});

export const pkcs11ParamsOf = (values: FormValues): PKCS11CSRGenerationParams => ({
	...csrParamsOf(values),
	driverPath: values.driverPath,
	slotId: Number(values.slotId),
	pin: values.pin,
	keyLabel: values.keyLabel.trim(),
});
