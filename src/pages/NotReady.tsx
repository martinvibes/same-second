import { Link } from "wouter";

export function NotReady() {
  return (
    <>
      <h1>This part isn't ready yet.</h1>
      <p>
        <Link href="/">Go to the home page</Link>
      </p>
    </>
  );
}
