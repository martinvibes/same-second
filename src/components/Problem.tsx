// What went wrong, next to the button that caused it, and read out at once.
export function Problem({ children }: { children: string | null }) {
  return children && (
    <p className="problem" role="alert">
      {children}
    </p>
  );
}
