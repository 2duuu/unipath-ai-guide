/** Date and number formatters for one interface locale. */
export function makeFormat(locale: string) {
  const formatDate = (value: string | Date, withTime = false) =>
    new Date(value).toLocaleDateString(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    });

  /** The euro always as a sign, other currencies as their code. */
  const money = (value: number, currency: string, digits: number) => value.toLocaleString(locale, {
    style: "currency", currency, currencyDisplay: currency === "EUR" ? "narrowSymbol" : "code", minimumFractionDigits: digits, maximumFractionDigits: digits,
  });

  return {
    /** In whole euros, or units of another currency. */
    money: (value: number, currency = "EUR") => money(value, currency, 0),
    /** With cents, when it has some. */
    price: (value: number, currency = "EUR") => money(value, currency, Number.isInteger(value) ? 0 : 2),
    date: (value: string | Date) => formatDate(value),
    dateTime: (value: string | Date) => formatDate(value, true),
    /** With every decimal that it has. */
    exact: (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 10 }),
    number: (value: number) => value.toLocaleString(locale),
    /** Always one decimal, for example 20.0. */
    decimal: (value: number) =>
      value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  };
}
