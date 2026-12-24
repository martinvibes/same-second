import { useEffect, useId, useRef, type ComponentProps } from "react";
import { Problem } from "../components/Problem";

/** Puts the cursor in the first box in this place when a problem with it is said, but not when it comes back with an old one. */
export function useFault<T extends HTMLElement>(problem: string | null) {
  const place = useRef<T>(null);
  const said = useRef(problem);
  useEffect(() => {
    if (problem && problem !== said.current) place.current?.querySelector<HTMLElement>("input, select")?.focus();
    said.current = problem;
  }, [problem]);
  return place;
}

/** Ties a box to the sentence about it, and to the note it has anyway. */
export const faulty = (problem: string | null, id: string, note?: string) => ({
  "aria-invalid": problem ? true : undefined,
  "aria-describedby": [problem && id, note].filter(Boolean).join(" ") || undefined,
});

type Props = { label: string; problem?: string | null } & ComponentProps<"input">;

export function Field({ label, problem = null, "aria-describedby": note, ...input }: Props) {
  const id = useId();
  const place = useFault<HTMLDivElement>(problem);
  return (
    <div className="field" ref={place}>
      <label>
        <span>{label}</span>
        <input autoComplete="off" {...input} {...faulty(problem, id, note)} />
      </label>
      <Problem id={id}>{problem}</Problem>
    </div>
  );
}

// The server says only what's wrong, not where.
const aboutNames = /nickname|already called/;

export const isAboutNickname = (problem: string | null) => problem !== null && aboutNames.test(problem);
