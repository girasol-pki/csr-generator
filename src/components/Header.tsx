import { ExternalLinkIcon, KeyRoundIcon, LockKeyholeIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { cn } from "@/lib/utils";
import { GithubIcon } from "./icons/github";
import { ModeToggle } from "./mode-toggle";
import { useTheme } from "./theme-provider";

type Props = {
	className?: string;
};

function ToolTab({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: ReactNode }) {
	const isActive = href === useLocation().pathname;

	return (
		<Link
			to={href}
			aria-current={isActive ? "page" : undefined}
			viewTransition
			className={cn(
				"flex items-center gap-2 h-9 px-4 rounded-md text-base font-semibold transition-colors select-none",
				isActive
					? "bg-primary text-primary-foreground dark:text-gray-100 pointer-events-none"
					: "text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 hover:bg-accent",
			)}
		>
			<Icon className="w-4 h-4 shrink-0" />
			{children}
		</Link>
	);
}

const SITE_LINK_CLASS =
	"flex items-center gap-1 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100 hover:underline underline-offset-4";

function SiteLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<a className={SITE_LINK_CLASS} href={href} target="_blank" rel="noopener">
			{children}
			<ExternalLinkIcon className="w-3 h-3 shrink-0" />
		</a>
	);
}

const ICON_BUTTON_CLASS = "size-8 p-0 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100";

// Las herramientas de la app van como pestañas; lo demás es información o lleva a la web de Girasol
// y va aparte, en una barra encima. Las dos filas comparten el borde derecho.
export function Header({ className }: Props) {
	const { theme } = useTheme();
	const location = useLocation();

	return (
		<header className={cn(className, "w-full box-border space-y-2")}>
			<div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 text-[0.8rem] font-medium">
				<nav aria-label="Girasol" className="flex flex-wrap items-center gap-x-5 gap-y-2">
					<Link
						to="/about"
						viewTransition
						className={cn(SITE_LINK_CLASS, location.pathname === "/about" && "underline pointer-events-none")}
					>
						Acerca
					</Link>
					<span aria-hidden className="h-3.5 w-px bg-border" />
					<SiteLink href="https://girasol.pe/casos-de-uso">Casos de uso</SiteLink>
					<SiteLink href="https://girasol.pe/partners">Partners</SiteLink>
					<SiteLink href="https://girasol.pe/soporte">Soporte</SiteLink>
					<SiteLink href="https://firmeasy.legal">FirmEasy</SiteLink>
				</nav>
				<span aria-hidden className="h-3.5 w-px bg-border" />
				{/* El margen negativo compensa el relleno de los botones: los íconos quedan al borde, como las pestañas. */}
				<div className="flex items-center gap-1 -me-2 text-base">
					<a
						href="https://github.com/girasol-pki/csr-generator"
						aria-label="Código en GitHub"
						target="_blank"
						rel="noopener"
						className={cn(
							ICON_BUTTON_CLASS,
							"flex items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
						)}
					>
						<GithubIcon className="block size-[1.1em]" />
					</a>
					<ModeToggle className={ICON_BUTTON_CLASS} />
				</div>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
				<div className="flex items-center gap-4">
					<a href="https://girasol.pe" target="_blank" rel="noopener">
						<img
							src="/logo-girasol.png"
							alt="Logo Girasol PE"
							className="block h-11 transition-[filter] duration-300"
							style={theme !== "light" ? { filter: "brightness(0) invert(1)" } : {}}
						/>
					</a>
					<picture className="block">
						<img src="/verified-by-sunat.svg" className="h-7" alt="Verificados por SUNAT" />
					</picture>
				</div>
				<nav aria-label="Herramientas" className="flex gap-1 p-1 rounded-lg border bg-muted/5">
					<ToolTab href="/" icon={KeyRoundIcon}>
						Generar CSR
					</ToolTab>
					<ToolTab href="/pfx" icon={LockKeyholeIcon}>
						Crear PFX
					</ToolTab>
				</nav>
			</div>
		</header>
	);
}
