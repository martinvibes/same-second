import { useEffect, useState } from "react";

const QUIET = 2; // empty squares around it, so a camera finds the edge

// The library loads only here: phones and the home page never need it. If it can't load, nothing
// shows, and the link in words beside it still works.
export function QrCode({ text, label }: { text: string; label: string }) {
  const [code, setCode] = useState<{ size: number; path: string } | null>(null);

  useEffect(() => {
    let wanted = true;
    import("qrcode")
      .then(({ create }) => {
        const { modules } = create(text, { errorCorrectionLevel: "M" });
        if (wanted) setCode({ size: modules.size, path: squares(modules) });
      })
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, [text]);

  if (!code) return null;
  const across = code.size + QUIET * 2;
  return (
    <svg className="qr" viewBox={`${-QUIET} ${-QUIET} ${across} ${across}`} role="img" aria-label={label}>
      <path d={code.path} shapeRendering="crispEdges" />
    </svg>
  );
}

function squares({ size, data }: { size: number; data: Uint8Array }): string {
  let path = "";
  data.forEach((dark, i) => {
    if (dark) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`;
  });
  return path;
}
