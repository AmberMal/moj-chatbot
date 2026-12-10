import Link from "next/link";

// Lekcja 11, Warsztat 2: wspólne menu panelu administratora (/admin/dashboard, /admin/users, /admin/security).
// Sam link nic nie odblokowuje – każda strona i każda akcja panelu sprawdza ADMIN_EMAILS na serwerze.
const LINKS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/users", label: "Użytkownicy" },
  { href: "/admin/security", label: "Bezpieczeństwo" },
] as const;

export default function AdminNav({ current }: { current: (typeof LINKS)[number]["href"] }) {
  return (
    <header className="admin-header">
      <div className="admin-top">
        <span className="brand-logo admin-logo">Amber</span>
        <span className="admin-badge">Panel administratora</span>
        <Link href="/" className="admin-back">
          ← Wróć do czatu
        </Link>
      </div>
      <nav className="admin-nav" aria-label="Panel administratora">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="admin-tab" aria-current={link.href === current ? "page" : undefined}>
            {link.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
