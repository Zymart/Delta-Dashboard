// The storefront rolls over at midnight in Manila, including for visitors overseas.
const calendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

export function holidayAt(now = new Date()) {
  const parts = Object.fromEntries(
    calendar.formatToParts(now).map(({ type, value }) => [type, Number(value)]),
  );
  const { year, month, day } = parts;
  if (month === 12 && day < 31) return { theme: 'christmas', year: year + 1 };
  if (month === 12 || (month === 1 && day <= 6)) {
    return { theme: 'new-year', year: month === 12 ? year + 1 : year };
  }
  return null;
}
