export function NewsForgeFooter() {
  return (
    <footer
      className="w-full border-t py-6 mt-8"
      style={{ borderTopColor: "var(--nf-border)" }}
    >
      <div className="max-w-[860px] mx-auto px-4 text-center">
        <p
          className="text-[13px] font-medium"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          NewsForge — Professional News Script Generator
        </p>
        <p
          className="text-[12px] mt-1"
          style={{ color: "var(--nf-text-muted)" }}
        >
          AI-assisted. Journalist-led.
        </p>
      </div>
    </footer>
  );
}
