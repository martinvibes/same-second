import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";

export function JoinByCode() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState(false);
  const [, go] = useLocation();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);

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
