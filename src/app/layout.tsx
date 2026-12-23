import type { Metadata, Viewport } from "next";
import { ServiceWorkerRegister } from "@/components/shell/sw-register";
import { Sora } from "next/font/google";
import "./globals.css";
import { PREFS_BOOT } from "@/lib/display-prefs";

// Display face for the wordmark and headings (D-041). next/font downloads it at build time and serves it
// from this app, so no reader's browser ever contacts a font host.
const sora = Sora({ subsets: ["latin"], display: "swap", variable: "--font-sora" });

export const metadata: Metadata = {
  title: { default: "OUT OF OFFICE.", template: "%s · OOO" },
  description: "Unfortunately, still with the same people.",
  applicationName: "OOO",
  robots: { index: false, follow: false }, // private household app
  appleWebApp: { capable: true, title: "OOO", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // safe-area insets for installed iPhone PWA
  themeColor: "#0E1114", // the brand's dark; light mode (D-075) keeps a dark status bar
  colorScheme: "dark light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Display preferences are applied to <html> before paint (D-056), so React must not fight them.
    <html lang="en-IN" className={`${sora.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
