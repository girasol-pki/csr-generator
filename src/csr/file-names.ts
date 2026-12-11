import { format } from "date-fns";
import type { Profile } from "./profile";

const MAX_SYSTEM_NAME_CHARS = 30;

const PROFILE_SLUGS: Record<Profile, string> = {
	automatedAgent: "agente",
	electronicBilling: "facturacion",
};

// Solo minúsculas ASCII, dígitos y guiones: el nombre sirve igual en Windows, macOS y Linux,
// y en un correo o un ZIP. Los puntos se quitan para que «S.A.C.» quede «sac» y no «s-a-c».
const slugOf = (value: string) =>
	value
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[.'’]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");

// Corta en el último guion para no dejar una palabra a medias; una sola palabra larga se corta igual.
function truncatedSlugOf(value: string, maxChars: number) {
	const slug = slugOf(value);
	if (slug.length <= maxChars) {
		return slug;
	}
	const lastHyphen = slug.slice(0, maxChars + 1).lastIndexOf("-");
	return lastHyphen > 0 ? slug.slice(0, lastHyphen) : slug.slice(0, maxChars);
}

// La llave y el CSR comparten este nombre; Rust le agrega el sufijo de cada uno y, si ya hay
// archivos con él en la carpeta, un número. En agente automatizado una empresa puede tener varios
// sistemas: el nombre del sistema los distingue.
export function csrFileStemOf(subject: { profile: Profile; ruc: string; commonName: string }, generatedAt: Date) {
	const systemName =
		subject.profile === "automatedAgent" ? truncatedSlugOf(subject.commonName, MAX_SYSTEM_NAME_CHARS) : "";
	return [subject.ruc, PROFILE_SLUGS[subject.profile], systemName, format(generatedAt, "yyyyMMdd")]
		.filter((part) => part !== "")
		.join("-");
}
