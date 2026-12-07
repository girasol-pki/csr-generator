import type { Profile } from "@/csr/profile";

export type PrivateKeyWithCSR = {
	profile: Profile;
	privateKeyPem: string | null;
	csrPem: string;
	publicKeySha256: string;
	generatedAt: Date;
};

export type PKCS11Slot = {
	id: number;
	label: string;
	manufacturer: string;
	model: string;
	serial_number: string;
	initialized: boolean;
	login_required: boolean;
};
