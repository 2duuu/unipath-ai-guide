/** One of several names, for example "A, B or C". */
export const anyOf = (names: string[], locale: string) =>
  new Intl.ListFormat(locale, { type: "disjunction" }).format(names);

/** Date and number formatters for one interface locale. */
export function makeFormat(locale: string) {
  const formatDate = (value: string | Date, withTime = false) =>
    new Date(value).toLocaleDateString(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    });

  return {
    date: (value: string | Date) => formatDate(value),
    dateTime: (value: string | Date) => formatDate(value, true),
    number: (value: number) => value.toLocaleString(locale),
    /** Always one decimal, for example 20.0. */
    decimal: (value: number) =>
      value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  };
}
