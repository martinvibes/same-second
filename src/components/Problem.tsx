type Props = { children: string | null; id?: string };

// What went wrong, next to the button or the field it's about, and read out at once.
export function Problem({ children, id }: Props) {
  return children && (
    <p className="problem" role="alert" id={id}>
      {children}
    </p>
  );
}
