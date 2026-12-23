import { Link } from "wouter";

export function Top({ code }: { code?: string }) {
  return (
    <header className="top">
      <Link href="/" className="name">
        Same Second
      </Link>
      {code ? <span>Room {code}</span> : <Link href="/proof">Does it work?</Link>}
    </header>
  );
}
