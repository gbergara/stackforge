export const monthly = (daily: number[]) => {
  const out: number[] = [];
  for (let i = daily.length - 1; i >= 0; i -= 30) out.unshift(daily[i]);
  return out;
};
