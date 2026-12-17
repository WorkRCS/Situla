import "bootstrap-icons/font/bootstrap-icons.css";
import "./globals.css";
import "./new-cinema.css";
import RouteProgress from "./components/route-progress.jsx";
import NetworkStatus from "./components/network-status.jsx";
import PwaRegister from "./components/pwa-register.jsx";
import PresenceTracker from "./components/presence-tracker.jsx";
import { IFRAME_PLAYER_ORIGINS } from "../src/player-urls.js";

export const metadata = {
  metadataBase: new URL("https://situla.vercel.app"),
  title: {
    default: "Situla — Discover & Watch",
    template: "%s | Situla"
  },
  description: "Discover movies, TV series, anime, and cartoons on Situla.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Situla" },
  icons: { icon: "/icon.svg", shortcut: "/icon.svg" },
  formatDetection: { telephone: false }
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b0f17"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        {IFRAME_PLAYER_ORIGINS.map((origin) => (
          <link key={"iframe-dns-" + origin} rel="dns-prefetch" href={"//" + new URL(origin).hostname} />
        ))}
        {IFRAME_PLAYER_ORIGINS.map((origin) => (
          <link key={"iframe-preconnect-" + origin} rel="preconnect" href={origin} />
        ))}
      </head>
      <body suppressHydrationWarning>
        <RouteProgress />
        {children}
        <NetworkStatus />
        <PwaRegister />
        <PresenceTracker />
      </body>
    </html>
  );
}
