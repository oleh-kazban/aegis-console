export interface FieldDescribedByOptions {
  id: string;
  hint?: string;
  error?: string;
  describedBy?: string;
}

/** Ids a control lists in `aria-describedby`: the caller ids, then the error or the hint. */
export function getFieldDescribedBy({
  id,
  hint,
  error,
  describedBy,
}: FieldDescribedByOptions): string | undefined {
  let message: string | undefined;
  if (error) {
    message = `${id}-error`;
  } else if (hint) {
    message = `${id}-hint`;
  }
  return [describedBy, message].filter(Boolean).join(' ') || undefined;
}
