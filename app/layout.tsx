import type { Metadata, Viewport } from "next";
import "./globals.css";
import BackForwardGuard from "./back-forward-guard";
import ThemeToggle from "./theme-toggle";
import { PRODUCT_COMPANY, PRODUCT_NAME, PRODUCT_SLOGAN, siteUrlBase } from "../lib/amber-product";

// Lekcja 11, Warsztat 3: adres bazowy (metadataBase) z NEXT_PUBLIC_SITE_URL – pełne adresy obrazka podglądu linku.
const base = siteUrlBase(process.env.NEXT_PUBLIC_SITE_URL);

export const metadata: Metadata = {
  ...(base ? { metadataBase: base } : {}),
  title: `${PRODUCT_NAME} – ${PRODUCT_SLOGAN.replace(/\.$/, "").toLowerCase()}`,
  description: `Asystent ${PRODUCT_COMPANY}. Zapytaj o cenę, usterkę albo serwis alarmu, kamer i ochrony przeciwpożarowej.`,
  applicationName: PRODUCT_NAME,
  openGraph: {
    title: `${PRODUCT_NAME} – ${PRODUCT_SLOGAN}`,
    description: `Asystent ${PRODUCT_COMPANY}. Zapytaj o cenę, usterkę albo serwis.`,
    siteName: PRODUCT_NAME,
    locale: "pl_PL",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#12161b" },
  ],
};

// Motyw z pamięci przeglądarki ustawiony przed pierwszym wyświetleniem – bez mignięcia złego motywu.
const THEME_SCRIPT = `try{if(localStorage.getItem("amber-motyw")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <BackForwardGuard />
        {children}
        <ThemeToggle />
      </body>
    </html>
  );
}
