import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";

// `open` where this is what the page is for. Otherwise a press opens it, and the cursor follows.
export function JoinByCode({ open: atOnce = false }: { open?: boolean }) {
  const [open, setOpen] = useState(atOnce);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState(false);
  const [, go] = useLocation();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && !atOnce) box.current?.focus();
  }, [open, atOnce]);

  if (!open) {
    return (
      <button type="button" className="quiet" onClick={() => setOpen(true)}>
        Join with a code
      </button>
    );
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (/^\d{4}$/.test(code)) go(`/r/${code}`);
    else setProblem(true);
  }

  return (
    <form className="join" onSubmit={join} noValidate>
      <label htmlFor={id}>4-digit code</label>
      <input
        ref={box}
        id={id}
        value={code}
        onChange={(event) => {
          setCode(event.target.value.replace(/\D/g, "").slice(0, 4));
          setProblem(false);
        }}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={problem}
        aria-describedby={problem ? `${id}-problem` : undefined}
      />
      <button type="submit" className="button">
        Join
      </button>
      {problem && (
        <p id={`${id}-problem`} role="alert">
          Type all 4 digits of the code.
        </p>
      )}
    </form>
  );
}
