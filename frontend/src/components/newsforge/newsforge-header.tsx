"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, Mic2, Clock, Activity } from "lucide-react";

import { APP_NAME, APP_TAGLINE } from "@/lib/constants";

const NAV = [
  { href: "/",        label: "Script",   icon: FileText },
  { href: "/voice",   label: "Voice",    icon: Mic2 },
  { href: "/voices",  label: "Profiles", icon: Mic2 },
  { href: "/history", label: "History",  icon: Clock },
  { href: "/engines", label: "Engines",  icon: Activity },
];

export function NewsForgeHeader() {
  const pathname = usePathname();
  return (
    <header
      className="w-full border-b"
      style={{ borderBottomColor: "var(--nf-accent)" }}
    >
      <div className="max-w-[860px] mx-auto px-4 py-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          {/* Branding */}
          <Link href="/" className="flex items-center gap-2.5">
            <div
              className="w-5 h-5 rounded-sm flex-shrink-0"
              style={{ backgroundColor: "var(--nf-accent)" }}
              aria-hidden="true"
            />
            <div>
              <div
                className="text-xl font-bold tracking-tight leading-none"
                style={{ color: "var(--nf-text-primary)" }}
              >
                {APP_NAME}
              </div>
              <p
                className="text-[11px] mt-0.5"
                style={{ color: "var(--nf-text-secondary)" }}
              >
                {APP_TAGLINE}
              </p>
            </div>
          </Link>

          {/* Nav */}
          <nav className="flex items-center gap-1 flex-wrap">
            {NAV.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== "/" && pathname?.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active
                      ? "var(--nf-accent)"
                      : "transparent",
                    color: active
                      ? "white"
                      : "var(--nf-text-secondary)",
                  }}
                >
                  <Icon size={13} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
