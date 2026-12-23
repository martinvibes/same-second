import { Link } from "wouter";
import { Top } from "../components/Top";
import { useTitle } from "../lib/arrive";

export function NotReady() {
  useTitle("Not ready yet");
  return (
    <>
      <Top />
      <main className="page">
        <h1>This part isn’t ready yet.</h1>
        <p>
          <Link href="/">Go to the home page</Link>
        </p>
      </main>
    </>
  );
}
