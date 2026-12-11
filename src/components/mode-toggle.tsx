import { LaptopIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function ModeToggle({ className }: { className?: string }) {
	const { theme, setTheme } = useTheme();

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" className={cn("p-2", className)}>
					<SunIcon className="size-[1.2em] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
					<MoonIcon className="absolute size-[1.2em] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
					<span className="sr-only">Toggle theme</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem disabled={theme === "light"} onClick={() => setTheme("light")}>
					<SunIcon className="w-5 h-5 shrink-0" />
					Claro
				</DropdownMenuItem>
				<DropdownMenuItem disabled={theme === "dark"} onClick={() => setTheme("dark")}>
					<MoonIcon className="w-5 h-5 shrink-0" />
					Oscuro
				</DropdownMenuItem>
				<DropdownMenuItem disabled={theme === "system"} onClick={() => setTheme("system")}>
					<LaptopIcon className="w-5 h-5 shrink-0" />
					Sistema
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
