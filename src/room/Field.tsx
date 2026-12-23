import type { ComponentProps } from "react";

export function Field({ label, ...input }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="field">
      <span>{label}</span>
      <input autoComplete="off" {...input} />
    </label>
  );
}
