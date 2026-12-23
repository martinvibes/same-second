import { Link } from "wouter";

export function Top() {
  return (
    <header className="top">
      <Link href="/" className="name">
        Same Second
      </Link>
      <Link href="/proof">Does it work?</Link>
    </header>
  );
}
