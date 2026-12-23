import { Link } from "wouter";
import { Top } from "./Top";

// For a build that was given no server, such as someone's own copy before `npx convex dev`.
export function Unconnected() {
  return (
    <>
      <Top />
      <main className="page">
        <h1>This copy isn’t connected to its server.</h1>
        <p>Rooms need one. The home page works without it.</p>
        <p>
          <Link href="/">Go to the home page</Link>
        </p>
      </main>
    </>
  );
}
