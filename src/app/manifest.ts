import type { MetadataRoute } from "next";

/** Web app manifest (BR-COM-01). Served at /manifest.webmanifest. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "OUT OF OFFICE.",
    short_name: "OOO",
    description: "Unfortunately, still with the same people.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0E1114",
    theme_color: "#0E1114",
    lang: "en-IN",
    categories: ["lifestyle", "finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Home-screen shortcuts for the quick-add actions are added when those forms exist (DESIGN_SYSTEM §7.2).
  };
}
