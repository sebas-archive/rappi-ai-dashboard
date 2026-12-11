import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Inter como respaldo abierto de San Francisco (en Apple se usa SF Pro vía la pila del sistema).
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Rappi Store Intelligence",
  description: "Store Availability Intelligence Platform: disponibilidad de tiendas y asistente de datos.",
};
export const viewport: Viewport = { themeColor: "#050507", colorScheme: "dark light" };

/** Aplica el tema guardado antes del primer pintado (evita el destello oscuro→claro). */
const THEME_BOOT = `try{var p=JSON.parse(localStorage.getItem("rsi-prefs-v1")||"{}"),t=p.theme||"dark";if(t==="auto")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t;document.documentElement.dataset.density=p.density||"comfortable";document.documentElement.dataset.motion=p.motion||"auto"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
