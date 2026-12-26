/** Likely currency of a country; only a default for price fields. */
export function currencyFor(region: string | undefined) {
  const known: Record<string, string> = {
    GB: 'GBP',
    US: 'USD',
    CH: 'CHF',
    CA: 'CAD',
    AU: 'AUD',
    SE: 'SEK',
    NO: 'NOK',
    DK: 'DKK',
    PL: 'PLN',
    CZ: 'CZK',
    JP: 'JPY',
    BR: 'BRL',
    MX: 'MXN',
    IN: 'INR',
    LI: 'CHF',
  };
  return (region && known[region]) || 'EUR';
}
