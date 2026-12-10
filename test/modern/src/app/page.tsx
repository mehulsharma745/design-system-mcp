import { Logo } from "../components/icons/logo";

export default function Page() {
  return (
    <main className="bg-[#155dfc] p-[24px] md:rounded-[10px]">
      <p style={{ color: "#fff" }}>Hello</p>
      {/* design-system-ignore */}
      <p style={{ color: "#ff00ff" }}>brand exception</p>
      <div className="w-[calc(100%-2rem)] h-[var(--spacing-card)]" />
      <Logo />
    </main>
  );
}
