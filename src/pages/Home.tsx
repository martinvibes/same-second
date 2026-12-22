import { Link } from "wouter";

export function Home() {
  return (
    <>
      <h1>Same ride. Same second. Who's paying more?</h1>
      <p className="actions">
        <Link href="/new">Start a round</Link>
        <Link href="/solo">I'm on my own</Link>
      </p>
    </>
  );
}
