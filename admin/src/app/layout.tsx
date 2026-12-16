import "@fontsource/lexend/400.css";
import "@fontsource/lexend/500.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "./globals.css";
import type { Metadata } from "next";
import AdminShell from "@/components/Layout/AdminShell";
import { SITE_NAME } from "@/config/site";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: `${SITE_NAME} admin`, template: `%s · ${SITE_NAME} admin` },
  description: `${SITE_NAME} admin website.`,
  robots: { index: false, follow: false },
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body className="font-sans antialiased" suppressHydrationWarning>
        <Providers>
          <AdminShell>{children}</AdminShell>
        </Providers>
      </body>
    </html>
  );
}
