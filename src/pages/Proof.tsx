import { Link } from "wouter";
import { Top } from "../components/Top";
import { useTitle } from "../lib/arrive";
import proof from "../data/proof.json";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const month = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export function Proof() {
  useTitle("Does it work?");
  const { prices, reader } = proof;
  const { published } = prices;
  const share = Math.round((prices.itemsWithSeveralPrices / prices.items) * 100);
  const rows = [
    {
      name: "Items with more than one price",
      ours: `${share}% (${prices.itemsWithSeveralPrices}\u00a0of\u00a0${prices.items})`,
      theirs: `${published.severalPricesPct}%`,
    },
    {
      name: "Average gap, for items with more than one price",
      ours: `${prices.averageGapPct}%`,
      theirs: `${published.averageGapPct}%`,
    },
    { name: "Largest gap", ours: `${prices.largestGapPct}%`, theirs: `${published.largestGapPct}%` },
  ];

  return (
    <>
      <Top />
      <main className="page">
        <h1>Does it work?</h1>

        <h2>Our price check, on real published prices</h2>
        <p>
          We ran this app’s price code on real prices that Consumer Reports, a US consumer group, released. They come from
          a {month(published.testedFrom)} study of the grocery shopping app Instacart by Consumer Reports, Groundwork
          Collaborative and More Perfect Union. Volunteers looked up the same groceries at the same time.
        </p>
        <p>An item is one product at one store. A gap is how much higher the highest price was than the lowest.</p>
        <table>
          <caption>Our numbers beside the published ones</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Our check</th>
              <th scope="col">Published</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>{row.ours}</td>
                <td>{row.theirs}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          We ran this on {day(prices.checkedOn)}.{" "}
          {prices.unreadableCells === 0
            ? "Our code could read every price in the files."
            : `Price entries our code couldn’t read, and left out: ${prices.unreadableCells}.`}
        </p>
        <p>
          We don’t expect an exact match. Our average gap is {prices.averageGapPct}% and theirs is{" "}
          {published.averageGapPct}%, and we don’t know for certain why. Consumer Reports left {published.entriesLeftOut}{" "}
          people’s entries out of the public files so that nobody can be identified, which could be one reason. Another
          could be how we count: we only count an item if at least {prices.minPrices} prices were recorded for it.
        </p>
        <p>
          <a href={published.article}>Read the Consumer Reports article</a>
        </p>
        <p>
          <a href={prices.source}>See the data they released</a>
        </p>
        <p>
          <a href={published.checkedAt}>Read the notes with their numbers</a>
        </p>
        <p>None of those three groups is involved in this app.</p>

        <h2>Reading screenshots</h2>
        {reader === null && (
          <p>We haven’t measured this yet. The results will go here once we’ve run it on real screenshots.</p>
        )}

        <h2>What we can’t tell you</h2>
        <ul>
          <li>Why two people were shown different prices.</li>
          <li>Whether it will happen again.</li>
          <li>Whether a screenshot was edited.</li>
        </ul>

        <p>
          <Link href="/">Go to the home page</Link>
        </p>
      </main>
    </>
  );
}
