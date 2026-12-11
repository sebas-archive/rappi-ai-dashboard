import { cn } from "@/lib/cn";

/** Wordmark «Rappi» (SVG sin modificar; solo se muestra si el archivo existe en `public/brand/logo/`). Conserva proporciones. */
export default function RappiLogo({ src, variant = "full", className }: { src: string | null; variant?: "full" | "mark"; className?: string }) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- SVG sin transformar, conserva proporciones
    <img src={src} alt="Rappi" draggable={false} className={cn("w-auto select-none object-contain", variant === "mark" ? "h-8" : "h-7", className)} />
  );
}

export const MUSTACHE_SRC = "/brand/icons/rappi-mustache-app-icon.jpg";

/**
 * Isotipo del bigote: icono de app (JPG 200×200, ráster). Se muestra cuadrado con esquinas redondeadas
 * como el icono de iOS/macOS; `size` ≤ 100 para no ampliarlo por encima de su resolución nativa.
 */
export function RappiMustache({ size = 32, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ráster original sin procesar
    <img src={MUSTACHE_SRC} alt="" aria-hidden width={size} height={size} draggable={false}
      className={cn("select-none object-cover shadow-[0_6px_16px_-6px_rgba(255,68,31,0.7),inset_0_0_0_0.5px_rgba(255,255,255,0.25)]", className)} style={{ width: size, height: size, borderRadius: size * 0.225 }} />
  );
}
