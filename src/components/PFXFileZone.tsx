import { CircleAlertIcon, CloudUploadIcon, type LucideIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InputSlot } from "@/pfx/pfx-inputs";

type Props = {
	label: string;
	extensions: string;
	icon: LucideIcon;
	slot: InputSlot<{ fileName: string }>;
	detail: string | null;
	mismatched: boolean;
	dragging: boolean;
	onPick: () => void;
	onRemove: () => void;
	removeLabel: string;
};

// Los tres estados ocupan el mismo alto para que cargar un archivo no mueva el formulario.
const ZONE_CLASS = "h-32 w-full rounded-lg border-2 p-3 text-sm";

function LoadedZone({
	fileName,
	detail,
	icon: Icon,
	mismatched,
	dragging,
	onRemove,
	removeLabel,
}: Pick<Props, "detail" | "icon" | "mismatched" | "dragging" | "onRemove" | "removeLabel"> & { fileName: string }) {
	return (
		<div
			className={cn(
				ZONE_CLASS,
				"flex flex-col justify-between",
				mismatched ? "border-destructive bg-destructive/5" : "border-primary",
				dragging && "border-dashed",
			)}
		>
			<div className="flex items-start justify-between">
				{mismatched ? (
					<CircleAlertIcon className="w-6 h-6 text-destructive" />
				) : (
					<Icon className="w-6 h-6 text-primary" />
				)}
				<button
					type="button"
					aria-label={removeLabel}
					onClick={onRemove}
					className="-m-1 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
				>
					<XIcon className="w-4 h-4" />
				</button>
			</div>
			<div className="min-w-0">
				<p className="font-semibold truncate" title={fileName}>
					{fileName}
				</p>
				<p className="text-xs text-muted-foreground truncate">{detail}</p>
			</div>
		</div>
	);
}

function PickZone({
	extensions,
	failure,
	dragging,
	onPick,
}: Pick<Props, "extensions" | "dragging" | "onPick"> & { failure: string | null }) {
	return (
		<button
			type="button"
			onClick={onPick}
			className={cn(
				ZONE_CLASS,
				"flex flex-col items-center justify-center gap-1.5 border-dashed text-center transition-colors select-none",
				failure === null
					? "border-muted-foreground/30 hover:border-primary/60 hover:bg-accent/40"
					: "border-destructive bg-destructive/5",
				dragging && failure === null && "border-primary bg-primary/5",
			)}
		>
			{failure === null ? (
				<>
					<CloudUploadIcon className="w-6 h-6 shrink-0 text-primary" />
					<span>{dragging ? "Suelta el archivo" : "Arrastra o selecciona el archivo"}</span>
					<span className="text-xs text-muted-foreground">{extensions}</span>
				</>
			) : (
				<>
					<CircleAlertIcon className="w-6 h-6 shrink-0 text-destructive" />
					<span className="text-xs font-medium text-destructive line-clamp-3">{failure}</span>
					<span className="text-xs text-muted-foreground">Elegir otro archivo</span>
				</>
			)}
		</button>
	);
}

export function PFXFileZone({ label, slot, mismatched, ...zone }: Props) {
	return (
		<div className="space-y-2 min-w-0">
			<p
				className={cn(
					"text-sm font-medium leading-none",
					(slot.status === "failed" || mismatched) && "text-destructive",
				)}
			>
				{label}
			</p>
			{slot.status === "loaded" ? (
				<LoadedZone {...zone} fileName={slot.summary.fileName} mismatched={mismatched} />
			) : (
				<PickZone {...zone} failure={slot.status === "failed" ? slot.message : null} />
			)}
		</div>
	);
}
