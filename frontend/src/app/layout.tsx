import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { NewsForgeHeader, NewsForgeFooter, ErrorBoundary } from "@/components/newsforge";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NewsForge — Professional News Script Generator",
  description:
    "AI-powered broadcast news script generation for journalists and news producers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-screen flex flex-col">
        <NewsForgeHeader />
        <main className="flex-1 w-full max-w-[860px] mx-auto px-4 py-8">
          <ErrorBoundary>
            {children}
          </ErrorBoundary>
        </main>
        <NewsForgeFooter />
        <Toaster />
      </body>
    </html>
  );
}
