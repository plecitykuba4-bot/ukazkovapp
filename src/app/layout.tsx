import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Barlow_Condensed } from "next/font/google";
import "./globals.css";
import { DevSwitcher } from "@/components/shared/dev-switcher";
import { TunnelNavigationFallback } from "@/components/shared/tunnel-navigation-fallback";
import { getRvx, themeCss } from "@/server/rvx";

// Ostré vysoké číslice pro časy a data v kalendáři (třída `font-time`).
const timeFont = Barlow_Condensed({
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700"],
  variable: "--font-time",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Fitness trenér",
  description: "Tréninkové plány, workouty a pokrok na jednom místě.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Uživatel musí mít možnost text zvětšit — nikdy nenastavuj maximumScale.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8f5" },
    { media: "(prefers-color-scheme: dark)", color: "#090b0b" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const rvx = await getRvx();
  return (
    <html lang="cs" suppressHydrationWarning className={timeFont.variable}>
      <body>
        {rvx?.color ? <style>{themeCss(rvx.color)}</style> : null}
        <Script id="fitness-theme-init" strategy="beforeInteractive">
          {`try{if(localStorage.getItem("fitness-theme")==="dark")document.documentElement.classList.add("dark")}catch{}`}
        </Script>
        {/* Vývojová pomůcka — v produkci se nevykreslí. */}
        <DevSwitcher />
        <TunnelNavigationFallback />
        <Script id="rvx-live-colour" strategy="afterInteractive">
          {`addEventListener("message",function(e){if(e.source!==parent)return;var c=e.data&&e.data.rvxColor;if(typeof c!=="string"||!/^#[0-9a-f]{6}$/i.test(c))return;var r=[1,3,5].map(function(i){return parseInt(c.slice(i,i+2),16)}),L=(0.2126*r[0]+0.7152*r[1]+0.0722*r[2])/255,s=document.documentElement.style,mx=function(k){return "#"+r.map(function(v){return Math.round(v*(1-k)).toString(16).padStart(2,"0")}).join("")};s.setProperty("--primary",c);s.setProperty("--primary-hover",mx(.12));s.setProperty("--primary-foreground",L>.45?"#10130d":"#ffffff");s.setProperty("--primary-strong",L>.45?mx(.45):c);s.setProperty("--ring",mx(.1));s.setProperty("--success",c)});`}
        </Script>
        {children}
      </body>
    </html>
  );
}
