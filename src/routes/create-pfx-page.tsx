import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CreatePFXForm } from "@/components/CreatePFXForm";
import { type CreatedPfx, PFXReview } from "@/components/PFXReview";
import { Layout } from "@/layout";
import { type PfxFormValues, pfxFileNameOf } from "@/pfx/pfx-form";
import {
	type CertificateSummary,
	certificateSummarySchema,
	type DroppedInput,
	droppedInputSchema,
	EMPTY_SLOT,
	type InputSlot,
	invokeErrorMessage,
	type PfxInputKind,
	type PrivateKeySummary,
	pairingOf,
	privateKeySummarySchema,
} from "@/pfx/pfx-inputs";

const PFX_INPUT_EVENT = "pfx-input";
const saveOutcomeSchema = z.enum(["saved", "cancelled"]);

export function CreatePFXPage() {
	const [certificate, setCertificate] = useState<InputSlot<CertificateSummary>>(EMPTY_SLOT);
	const [privateKey, setPrivateKey] = useState<InputSlot<PrivateKeySummary>>(EMPTY_SLOT);
	const [dropError, setDropError] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);
	const [created, setCreated] = useState<CreatedPfx | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	// Cambiarla vuelve a montar el formulario: «Crear otro» empieza con la contraseña vacía.
	const [formKey, setFormKey] = useState(0);

	const pairing = pairingOf(certificate, privateKey);

	const applyInput = useCallback((dropped: DroppedInput) => {
		setCreated(null);
		setDropError(null);
		switch (dropped.kind) {
			case "certificate":
				setCertificate({ status: "loaded", summary: dropped.summary });
				return;
			case "privateKey":
				setPrivateKey({ status: "loaded", summary: dropped.summary });
				return;
			case "error": {
				const failed = { status: "failed", message: dropped.message } as const;
				if (dropped.target === "certificate") {
					setCertificate(failed);
				} else if (dropped.target === "privateKey") {
					setPrivateKey(failed);
				} else {
					setDropError(dropped.message);
				}
			}
		}
	}, []);

	// Rust guarda los archivos mientras la pantalla está abierta y los descarta al salir.
	useEffect(() => {
		void invoke("reset_pfx_inputs");
		const stopDropped = listen(PFX_INPUT_EVENT, (event) => {
			const dropped = droppedInputSchema.safeParse(event.payload);
			if (dropped.success) {
				applyInput(dropped.data);
			}
		});
		const stopDragging = getCurrentWebview().onDragDropEvent((event) => {
			setDragging(event.payload.type === "enter" || event.payload.type === "over");
		});
		return () => {
			void stopDropped.then((stop) => stop());
			void stopDragging.then((stop) => stop());
			void invoke("reset_pfx_inputs");
		};
	}, [applyInput]);

	async function pick(kind: PfxInputKind) {
		try {
			if (kind === "certificate") {
				const summary = certificateSummarySchema.nullable().parse(await invoke("pick_pfx_certificate"));
				if (summary) {
					applyInput({ kind, summary });
				}
			} else {
				const summary = privateKeySummarySchema.nullable().parse(await invoke("pick_pfx_private_key"));
				if (summary) {
					applyInput({ kind, summary });
				}
			}
		} catch (error) {
			applyInput({ kind: "error", target: kind, message: invokeErrorMessage(error) });
		}
	}

	async function remove(kind: PfxInputKind) {
		try {
			await invoke("remove_pfx_input", { kind });
		} catch (error) {
			toast.error("No se pudo quitar el archivo", { description: invokeErrorMessage(error), closeButton: true });
			return;
		}
		setCreated(null);
		if (kind === "certificate") {
			setCertificate(EMPTY_SLOT);
		} else {
			setPrivateKey(EMPTY_SLOT);
		}
	}

	function onCreated(values: PfxFormValues) {
		if (certificate.status !== "loaded") {
			return;
		}
		setCreated({ format: values.format, fileName: pfxFileNameOf(certificate.summary.fileName) });
		toast.success("PFX creado", {
			description: "Guárdalo y anota la contraseña en un lugar seguro.",
			closeButton: true,
		});
	}

	const clearCreated = useCallback(() => setCreated(null), []);

	async function save() {
		if (!created) {
			return;
		}
		setIsSaving(true);
		try {
			const outcome = saveOutcomeSchema.parse(await invoke("save_pfx", { fileName: created.fileName }));
			if (outcome === "saved") {
				toast.success("PFX guardado correctamente", { closeButton: true });
			}
		} catch (error) {
			toast.error("No se pudo guardar el PFX", { description: invokeErrorMessage(error), closeButton: true });
		} finally {
			setIsSaving(false);
		}
	}

	async function reset() {
		await invoke("reset_pfx_inputs");
		setCertificate(EMPTY_SLOT);
		setPrivateKey(EMPTY_SLOT);
		setDropError(null);
		setCreated(null);
		setFormKey((key) => key + 1);
	}

	return (
		<Layout>
			<div className="mb-10">
				<h1 className="text-primary font-bold text-2xl text-center mb-2">Crear PFX o P12</h1>
				<p className="text-center">
					Une el certificado emitido por FirmEasy y la llave privada de tu CSR en un solo archivo protegido con
					contraseña
				</p>
			</div>
			<div className="flex gap-10 items-start">
				<CreatePFXForm
					key={formKey}
					className="w-[480px] shrink-0"
					certificate={certificate}
					privateKey={privateKey}
					pairing={pairing}
					dropError={dropError}
					dragging={dragging}
					onPick={pick}
					onRemove={remove}
					onCreated={onCreated}
					onChanged={clearCreated}
				/>
				<PFXReview
					className="flex-1 min-w-0"
					certificate={certificate}
					privateKey={privateKey}
					pairing={pairing}
					created={created}
					isSaving={isSaving}
					onSave={save}
					onReset={reset}
				/>
			</div>
		</Layout>
	);
}
