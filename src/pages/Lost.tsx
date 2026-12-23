import { Link } from "wouter";
import { Top } from "../components/Top";
import { useTitle } from "../lib/arrive";

export function Lost() {
  useTitle("Page not found");
  return (
    <>
      <Top />
      <main className="page">
        <h1>There’s no page here.</h1>
        <p>
          <Link href="/">Go to the home page</Link>
        </p>
      </main>
    </>
  );
}
