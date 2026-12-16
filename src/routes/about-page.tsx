import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale/es";
import {
	ArrowRightIcon,
	ExternalLinkIcon,
	KeyRoundIcon,
	LockKeyholeIcon,
	type LucideIcon,
	ShieldCheckIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Layout } from "@/layout";

const RELEASE_DATE = format(parseISO(__APP_RELEASE_DATE__), "d 'de' MMMM 'de' yyyy", { locale: es });

function ToolLink({
	href,
	icon: Icon,
	title,
	children,
}: {
	href: string;
	icon: LucideIcon;
	title: string;
	children: ReactNode;
}) {
	return (
		<Link
			to={href}
			viewTransition
			className="group flex items-start gap-4 rounded-lg border p-5 transition-colors hover:border-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
		>
			<Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
			<span className="flex-1 space-y-1">
				<span className="block font-semibold">{title}</span>
				<span className="block text-sm text-muted-foreground text-pretty">{children}</span>
			</span>
			<ArrowRightIcon
				aria-hidden
				className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
			/>
		</Link>
	);
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-6 py-3">
			<dt className="text-muted-foreground">{term}</dt>
			<dd className="text-right">{children}</dd>
		</div>
	);
}

export function AboutPage() {
	return (
		<Layout>
			<div className="mb-10 text-center">
				<h1 className="text-primary font-bold text-2xl mb-2">Girasol CSR Generator</h1>
				<p>Todo lo que necesitas para solicitar y usar tu certificado de agente automatizado de FirmEasy</p>
			</div>
			<div className="max-w-4xl mx-auto space-y-10">
				<div className="grid gap-5 md:grid-cols-2">
					<ToolLink href="/" icon={KeyRoundIcon} title="Generar CSR">
						Crea la llave privada y el CSR con los que solicitas el certificado.
					</ToolLink>
					<ToolLink href="/pfx" icon={LockKeyholeIcon} title="Crear PFX">
						Une el certificado emitido y su llave privada en un solo archivo con contraseña.
					</ToolLink>
				</div>

				<div className="flex items-start justify-center gap-3">
					<ShieldCheckIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
					<p className="text-pretty">
						<span className="font-semibold">Todo ocurre en tu equipo.</span> Esta aplicación no envía ninguna
						información a servidores externos.
					</p>
				</div>

				<dl className="divide-y border-y text-sm">
					<Detail term="Versión">{__APP_VERSION__}</Detail>
					<Detail term="Fecha de lanzamiento">{RELEASE_DATE}</Detail>
					<Detail term="Desarrollado por">Girasol PE S.C.R.L.</Detail>
					<Detail term="RUC">20605042512</Detail>
					<Detail term="Licencia">MIT, código abierto</Detail>
					<Detail term="Código fuente">
						<a
							className="inline-flex items-center gap-1 text-primary hover:underline underline-offset-4"
							href="https://github.com/girasol-pki/csr-generator"
							target="_blank"
							rel="noopener"
						>
							github.com/girasol-pki/csr-generator
							<ExternalLinkIcon aria-hidden className="size-3 shrink-0" />
						</a>
					</Detail>
				</dl>
			</div>
		</Layout>
	);
}
