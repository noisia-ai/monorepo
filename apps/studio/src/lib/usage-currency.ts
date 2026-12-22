/** Display only. Policy limits and receipt sums retain their original units. */
export function usageCurrency(locale:string) {
  return new Intl.NumberFormat(locale,{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:2});
}
