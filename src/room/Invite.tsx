import { useEffect, useState } from "react";
import { Problem } from "../components/Problem";
import { QrCode } from "../components/QrCode";
import { deviceKind } from "../lib/identity";

// How others get in. A laptop shows a code to scan; a phone hands the link on.
export function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState<boolean | null>(null); // false when the browser wouldn't
  const link = `${window.location.origin}/r/${code}`;
  const onLaptop = deviceKind() === "laptop";
  const canShare = !onLaptop && "share" in navigator;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true));

  async function pass() {
    setCopied(null);
    try {
      await (canShare ? navigator.share({ title: "Same Second", url: link }) : copy());
    } catch (error) {
      // Closing the share sheet is a choice, not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setCopied(false);
    }
  }

  return (
    <div className="invite">
      {onLaptop && <QrCode text={link} label={`QR code that opens room ${code}`} />}
      <div>
        {(onLaptop || copied === false) && <p>{link.replace(/^https?:\/\//, "")}</p>}
        <Problem>{copied === false ? "That didn’t work. Copy the link above yourself." : null}</Problem>
        <button type="button" className="button second" onClick={pass} aria-live="polite">
          {copied ? "Copied" : canShare ? "Share the link" : "Copy the link"}
        </button>
      </div>
    </div>
  );
}
