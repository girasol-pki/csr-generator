import { format as formatDate } from "date-fns";
import {
	CheckIcon,
	CircleCheckIcon,
	CircleIcon,
	CircleXIcon,
	InfoIcon,
	LoaderIcon,
	LockKeyholeIcon,
	RotateCcwIcon,
	SaveIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PFX_FORMAT_OPTIONS, type PfxFormat } from "@/pfx/pfx-form";
import {
	type CertificateSummary,
	type InputSlot,
	type Pairing,
	type PrivateKeySummary,
	validityOf,
} from "@/pfx/pfx-inputs";
import { Button } from "./ui/button";

export type CreatedPfx = {
	format: PfxFormat;
	fileName: string;
};

type Props = {
	className?: string;
	certificate: InputSlot<CertificateSummary>;
	privateKey: InputSlot<PrivateKeySummary>;
	pairing: Pairing;
	created: CreatedPfx | null;
	isSaving: boolean;
	onSave: () => void;
	onReset: () => void;
};

const dayOf = (unixSeconds: number) => formatDate(new Date(unixSeconds * 1000), "dd/MM/yyyy");

function Details({ rows }: { rows: ReadonlyArray<[string, ReactNode]> }) {
	return (
		<dl className="grid grid-cols-[11rem_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
			{rows.map(([term, description]) => (
				<div key={term} className="contents">
					<dt className="text-muted-foreground">{term}</dt>
					<dd>{description}</dd>
				</div>
			))}
		</dl>
	);
}

function Fingerprint({ value, className }: { value: string; className?: string }) {
	return <span className={cn("font-mono text-[0.8rem] break-all select-text", className)}>{value}</span>;
}

function Validity({ certificate }: { certificate: CertificateSummary }) {
	const validity = validityOf(certificate, new Date());
	return (
		<span>
			{dayOf(certificate.notBefore)} – {dayOf(certificate.notAfter)}
			{validity === "expired" && <span className="ms-2 font-semibold text-destructive">Vencido</span>}
			{validity === "notYetValid" && (
				<span className="ms-2 font-semibold text-amber-600 dark:text-amber-400">Aún no vigente</span>
			)}
		</span>
	);
}

function ChecklistItem({ label, slot }: { label: string; slot: InputSlot<unknown> }) {
	return (
		<li className="flex items-center gap-3">
			{slot.status === "loaded" && <CheckIcon className="w-5 h-5 text-primary" />}
			{slot.status === "failed" && <CircleXIcon className="w-5 h-5 text-destructive" />}
			{slot.status === "empty" && <CircleIcon className="w-5 h-5 text-muted-foreground" />}
			{label}
		</li>
	);
}

export function PFXReview({ className, certificate, privateKey, pairing, created, isSaving, onSave, onReset }: Props) {
	const panelClass = cn(
		className,
		"rounded-md border p-7 min-h-[520px]",
		pairing === "mismatched" ? "border-destructive" : "border-primary",
	);

	if (certificate.status !== "loaded" || privateKey.status !== "loaded") {
		return (
			<section className={cn(panelClass, "space-y-5")}>
				<h2 className="text-lg font-semibold">Revisión</h2>
				<p className="max-w-prose text-pretty">
					Carga el certificado y la llave: antes de crear el PFX se comprueba que forman pareja.
				</p>
				<ul className="space-y-2.5">
					<ChecklistItem label="Certificado" slot={certificate} />
					<ChecklistItem label="Llave privada" slot={privateKey} />
				</ul>
				<p className="flex max-w-prose pt-3 text-sm text-muted-foreground text-pretty">
					<InfoIcon className="w-4 h-4 shrink-0 me-2 mt-0.5" />
					¿Generaste la llave en un token PKCS#11? Importa el certificado al token: la llave no sale de él y no hace
					falta un PFX.
				</p>
			</section>
		);
	}

	const subject = certificate.summary;

	if (pairing === "mismatched") {
		return (
			<section className={cn(panelClass, "space-y-5")}>
				<h2 className="flex items-center gap-2 text-lg font-semibold text-destructive">
					<CircleXIcon className="w-5 h-5 shrink-0" />
					La llave no corresponde al certificado
				</h2>
				<p className="max-w-prose text-pretty">
					El certificado se emitió para otra llave. Con estos dos archivos el PFX no serviría para firmar.
				</p>
				<Details
					rows={[
						["Llave del certificado", <Fingerprint key="certificate" value={subject.publicKeySha256} />],
						[
							"Llave cargada",
							<Fingerprint key="privateKey" value={privateKey.summary.publicKeySha256} className="text-destructive" />,
						],
						["Titular (CN)", subject.commonName ?? "—"],
						["Vigencia", <Validity key="validity" certificate={subject} />],
					]}
				/>
				<div className="max-w-prose space-y-1.5 border-t pt-5 text-sm text-pretty">
					<p className="font-semibold">Cómo encontrar la llave correcta</p>
					<p>
						El nombre de la llave lleva la fecha en que generaste el CSR y, si la generaste con esta versión, empieza
						con el RUC: busca la que coincide con la solicitud de este certificado.
					</p>
					<p>Si no la encuentras, genera un CSR nuevo y solicita otro certificado: una llave perdida no se recupera.</p>
				</div>
			</section>
		);
	}

	if (created) {
		return (
			<section className={cn(panelClass, "space-y-5")}>
				<h2 className="text-lg font-semibold text-primary">PFX creado</h2>
				<div className="flex max-w-xl items-center gap-4 rounded-md bg-muted/10 p-4">
					<LockKeyholeIcon className="w-7 h-7 shrink-0 text-primary" />
					<div className="min-w-0">
						<p className="font-semibold truncate">{created.fileName}</p>
						<p className="text-sm text-muted-foreground">
							{PFX_FORMAT_OPTIONS[created.format].label} · certificado y llave privada
						</p>
					</div>
				</div>
				<p className="flex max-w-xl text-sm font-semibold text-amber-600 dark:text-amber-400 text-pretty">
					<InfoIcon className="w-4 h-4 shrink-0 me-2 mt-0.5" />
					Guarda la contraseña aparte: sin ella el PFX no se puede abrir, y con ella cualquiera puede firmar en tu
					nombre.
				</p>
				<div className="flex flex-wrap gap-3">
					<Button
						onClick={onSave}
						disabled={isSaving}
						className="flex px-6 w-56 dark:text-gray-100 dark:hover:text-gray-50 select-none"
					>
						{isSaving ? (
							<LoaderIcon className="w-5 h-5 me-2 shrink-0 animate-spin" />
						) : (
							<SaveIcon className="w-5 h-5 me-2 shrink-0" />
						)}
						<span className="block text-base leading-6">Guardar PFX</span>
					</Button>
					<Button variant="outline" onClick={onReset} className="flex px-5 select-none">
						<RotateCcwIcon className="w-4 h-4 me-2 shrink-0" />
						Crear otro
					</Button>
				</div>
			</section>
		);
	}

	return (
		<section className={cn(panelClass, "space-y-5")}>
			<h2 className="flex items-center gap-2 text-lg font-semibold text-primary">
				<CircleCheckIcon className="w-5 h-5 shrink-0" />
				La llave corresponde al certificado
			</h2>
			<Details
				rows={[
					["Titular (CN)", subject.commonName ?? "—"],
					["Razón social", subject.organization ?? "—"],
					["RUC", subject.ruc ?? "—"],
					["Emitido por", subject.issuer ?? "—"],
					["Vigencia", <Validity key="validity" certificate={subject} />],
					["Huella de la llave", <Fingerprint key="fingerprint" value={subject.publicKeySha256} />],
				]}
			/>
			<p className="text-sm text-muted-foreground">Revisa el titular y la vigencia antes de crear el PFX.</p>
		</section>
	);
}
