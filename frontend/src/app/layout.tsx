import type { Metadata } from "next";
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ErrorBoundary } from "@/components/newsforge";
import { TopBar } from "@/components/srshti/top-bar";
import { EnginePulseStrip } from "@/components/srshti/engine-pulse-strip";
import { SrshtiDrawer } from "@/components/srshti/srshti-drawer-mount";
import "./globals.css";

const fontDisplay = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
});

const fontBody = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const fontMono = JetBrains_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "News Srshti — Where every story comes into being",
  description:
    "AI-powered news production platform — from topic to broadcast voiceover, in one cinematic studio.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${fontDisplay.variable} ${fontBody.variable} ${fontMono.variable} dark h-full antialiased`}
    >
      <body
        className="min-h-screen flex flex-col"
        style={{
          backgroundColor: "var(--srshti-stage)",
          color: "var(--srshti-pearl)",
        }}
      >
        <ErrorBoundary>
          <TopBar />
          <main className="flex-1 w-full max-w-screen-xl mx-auto px-6 py-8">
            {children}
          </main>
          <EnginePulseStrip />
          <SrshtiDrawer />
        </ErrorBoundary>
        <Toaster />
      </body>
    </html>
  );
}
