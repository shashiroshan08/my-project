import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { CometCursor } from "@/components/layout/comet-cursor";
import { ZodCspInit } from "@/components/layout/zod-csp-init";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta-sans",
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "RoomieFlow — Smart Shared Living & Expense Management",
    template: "%s | RoomieFlow",
  },
  description:
    "Split rent, track utilities, manage household tasks, and stay balanced with your roommates. Built for college students and young professionals in India.",
  applicationName: "RoomieFlow",
  keywords: [
    "roommate expense tracker",
    "shared living India",
    "rent splitter",
    "household task tracker",
    "flatmate app",
    "UPI bill split",
  ],
};

export const viewport: Viewport = {
  themeColor: "#0B1530",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-surface-muted font-sans text-ink-900 selection:bg-sky-soft-100 selection:text-royal-900">
        <ZodCspInit />
        {children}
        <CometCursor />
      </body>
    </html>
  );
}

