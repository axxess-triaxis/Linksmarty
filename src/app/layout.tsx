import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Linksmarty",
  description: "Lead research and founder-approved LinkedIn notes for AXXESS TRIaxis. No scraping, no automated messages.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link href="/" className="brand">
            Linksmarty
          </Link>
          <nav>
            <Link href="/">Approval queue</Link>
            <Link href="/import">Import CSV</Link>
            <Link href="/exclusions">Exclusion list</Link>
          </nav>
        </header>
        <p className="rule" role="note">
          Linksmarty never scrapes LinkedIn and never sends anything. You copy each approved note and send it
          yourself, by hand.
        </p>
        <main>{children}</main>
      </body>
    </html>
  );
}
