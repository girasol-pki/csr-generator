import { zodResolver } from "@hookform/resolvers/zod";
import { invoke } from "@tauri-apps/api/core";
import {
	ChevronDownIcon,
	ChevronRightIcon,
	FileCheckIcon,
	InfoIcon,
	KeyRoundIcon,
	LoaderIcon,
	LockKeyholeIcon,
	SlidersHorizontalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PFX_FORM_DEFAULTS, PFX_FORMAT_OPTIONS, PFX_FORMATS, type PfxFormValues, pfxFormSchema } from "@/pfx/pfx-form";
import {
	type CertificateSummary,
	type InputSlot,
	invokeErrorMessage,
	type Pairing,
	type PfxInputKind,
	type PrivateKeySummary,
} from "@/pfx/pfx-inputs";
import { PFXFileZone } from "./PFXFileZone";
import { Button } from "./ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "./ui/form";
import { Input } from "./ui/input";

type Props = {
	className?: string;
	certificate: InputSlot<CertificateSummary>;
	privateKey: InputSlot<PrivateKeySummary>;
	pairing: Pairing;
	dropError: string | null;
	dragging: boolean;
	onPick: (kind: PfxInputKind) => void;
	onRemove: (kind: PfxInputKind) => void;
	onCreated: (values: PfxFormValues) => void;
	onChanged: () => void;
};

const certificateDetailOf = ({ encoding, commonName }: CertificateSummary) =>
	commonName === null ? encoding : `${encoding} · ${commonName}`;

const KEY_HINT = "La llave es la que guardaste al generar el CSR de este certificado.";
const MISMATCH_HINT =
	"Esta llave no es la del certificado. Usa la que guardaste al generar el CSR de este certificado.";

export function CreatePFXForm({
	className,
	certificate,
	privateKey,
	pairing,
	dropError,
	dragging,
	onPick,
	onRemove,
	onCreated,
	onChanged,
}: Props) {
	const [advancedOpen, setAdvancedOpen] = useState(false);
	const [isCreating, setIsCreating] = useState(false);

	const form = useForm<PfxFormValues>({
		resolver: zodResolver(pfxFormSchema),
		mode: "onTouched",
		defaultValues: PFX_FORM_DEFAULTS,
	});

	// Un PFX ya creado deja de valer si cambian la contraseña o el formato.
	useEffect(() => {
		const subscription = form.watch((_, { type }) => {
			if (type === "change") {
				onChanged();
			}
		});
		return () => subscription.unsubscribe();
	}, [form, onChanged]);

	const mismatched = pairing === "mismatched";
	const hint = dropError ?? (mismatched ? MISMATCH_HINT : KEY_HINT);

	async function onSubmit(values: PfxFormValues) {
		setIsCreating(true);
		try {
			await invoke("create_pfx", { password: values.password, format: values.format });
			onCreated(values);
		} catch (error) {
			toast.error("No se pudo crear el PFX", { description: invokeErrorMessage(error), closeButton: true });
		} finally {
			setIsCreating(false);
		}
	}

	return (
		<Form {...form}>
			<form onSubmit={form.handleSubmit(onSubmit)} className={cn(className, "space-y-6")}>
				<div className="space-y-2">
					<div className="grid grid-cols-2 gap-4">
						<PFXFileZone
							label="Certificado .CER / .CRT"
							extensions=".cer, .crt, .pem"
							icon={FileCheckIcon}
							slot={certificate}
							detail={certificate.status === "loaded" ? certificateDetailOf(certificate.summary) : null}
							mismatched={false}
							dragging={dragging}
							onPick={() => onPick("certificate")}
							onRemove={() => onRemove("certificate")}
							removeLabel="Quitar el certificado"
						/>
						<PFXFileZone
							label="Llave privada .KEY / .PEM"
							extensions=".key, .pem"
							icon={KeyRoundIcon}
							slot={privateKey}
							detail={
								privateKey.status === "loaded"
									? `${privateKey.summary.algorithm} · ${privateKey.summary.encoding}`
									: null
							}
							mismatched={mismatched}
							dragging={dragging}
							onPick={() => onPick("privateKey")}
							onRemove={() => onRemove("privateKey")}
							removeLabel="Quitar la llave"
						/>
					</div>
					<p
						role={dropError || mismatched ? "alert" : undefined}
						className={cn(
							"min-h-[2lh] text-[0.8rem] text-pretty",
							dropError || mismatched ? "font-medium text-destructive" : "text-muted-foreground",
						)}
					>
						{hint}
					</p>
				</div>

				<FormField
					control={form.control}
					name="password"
					render={({ field, fieldState }) => (
						<FormItem>
							<FormLabel>Asigna una contraseña al PFX</FormLabel>
							<FormControl>
								<Input {...field} type="password" autoComplete="new-password" />
							</FormControl>
							{fieldState.error ? <FormMessage /> : <FormDescription>Mínimo 10 caracteres.</FormDescription>}
						</FormItem>
					)}
				/>
				<FormField
					control={form.control}
					name="confirmation"
					render={({ field }) => (
						<FormItem>
							<FormLabel>Repite la contraseña</FormLabel>
							<FormControl>
								<Input {...field} type="password" autoComplete="new-password" />
							</FormControl>
							{/* El espacio reserva la línea del error para que no empuje el formulario. */}
							<FormMessage>{" "}</FormMessage>
						</FormItem>
					)}
				/>

				<div className="border border-dashed border-muted-foreground/30 rounded-md">
					<button
						type="button"
						aria-expanded={advancedOpen}
						className="flex items-center w-full px-4 py-2 text-sm text-muted-foreground hover:text-foreground select-none"
						onClick={() => setAdvancedOpen((open) => !open)}
					>
						{advancedOpen ? (
							<ChevronDownIcon className="w-4 h-4 me-2 shrink-0" />
						) : (
							<ChevronRightIcon className="w-4 h-4 me-2 shrink-0" />
						)}
						<SlidersHorizontalIcon className="w-4 h-4 me-2 shrink-0" />
						<span>Opciones avanzadas</span>
					</button>
					{advancedOpen && (
						<div className="px-4 pb-4 pt-3 border-t border-muted-foreground/20">
							<FormField
								control={form.control}
								name="format"
								render={({ field }) => (
									<FormItem>
										<FormLabel>Formato del PFX</FormLabel>
										<div className="space-y-2">
											{PFX_FORMATS.map((format) => (
												<label
													key={format}
													className="flex gap-3 items-start rounded-md border px-3 py-2.5 cursor-pointer transition-colors border-input hover:bg-accent/40 has-checked:border-primary has-checked:bg-primary/5"
												>
													<input
														type="radio"
														name={field.name}
														value={format}
														checked={field.value === format}
														onChange={() => field.onChange(format)}
														className="mt-1 accent-primary"
													/>
													<span className="space-y-1">
														<span className="flex items-center gap-2 text-sm font-medium">
															{PFX_FORMAT_OPTIONS[format].label}
															<span className="rounded-full bg-muted/30 px-2 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-muted-foreground">
																{PFX_FORMAT_OPTIONS[format].badge}
															</span>
														</span>
														<span className="block text-[0.8rem] text-muted-foreground">
															{PFX_FORMAT_OPTIONS[format].description}
														</span>
													</span>
												</label>
											))}
										</div>
									</FormItem>
								)}
							/>
						</div>
					)}
				</div>

				<Button
					type="submit"
					disabled={isCreating || pairing !== "matching"}
					className="flex px-6 dark:text-gray-100 dark:hover:text-gray-50 select-none w-full"
				>
					{isCreating ? (
						<LoaderIcon className="w-5 h-5 me-2 shrink-0 animate-spin" />
					) : (
						<LockKeyholeIcon className="w-5 h-5 me-2 shrink-0" />
					)}
					<span className="block text-lg leading-6">Crear PFX</span>
				</Button>
				<span className="flex text-sm text-muted leading-4 text-pretty">
					<InfoIcon className="inline w-4 h-4 shrink-0 me-2" />
					Todo ocurre en tu equipo: el certificado, la llave y la contraseña no salen de él.
				</span>
			</form>
		</Form>
	);
}
