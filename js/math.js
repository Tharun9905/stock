/**
 * Financial math engine for interactive lesson calculators ("Numbers maarchi chudu").
 */

const NUMBER_FMT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export function formatNum(v) {
  return NUMBER_FMT.format(v).replace('-', '−');
}

export function formatMoney(v) {
  return (v < 0 ? '−' : '') + '₹' + formatNum(Math.abs(v));
}

export const MEASURES = Object.freeze({
  '+': ['First amount (₹)', 'Second amount (₹)', 'Combined value', 'Oke period ki chendina amounts okkasari maatrame add cheyyi. Double counting avoid cheyyi.', (a, b) => a + b, (a, b) => `${formatMoney(a)} + ${formatMoney(b)}`],
  '-': ['Starting amount (₹)', 'Amount to subtract (₹)', 'Difference', 'First amount nunchi second amount theeseyyi. Negative answer vasthe direction gamaninchu.', (a, b) => a - b, (a, b) => `${formatMoney(a)} − ${formatMoney(b)}`],
  '*': ['Rate (₹)', 'Quantity', 'Total value', 'Okkokka unit rate ni quantity tho multiply cheyyi. Units match ayyayo chudu.', (a, b) => a * b, (a, b) => `${formatMoney(a)} × ${formatNum(b)}`],
  '/': ['Amount (₹)', 'Divisor', 'Equal division', 'Total amount ni equal parts ga divide chesthe okko part value vasthundi.', (a, b) => a / b, (a, b) => `${formatMoney(a)} ÷ ${formatNum(b)}`],
  r: ['Part (₹)', 'Base (₹)', 'Percentage share', 'Part ni correct base tho divide chesi 100 tho multiply cheyyi. Base maarithe percentage maaruthundi.', (a, b) => (a / b) * 100, (a, b) => `${formatMoney(a)} ÷ ${formatMoney(b)} × 100`],
  p: ['Base (₹)', 'Rate (%)', 'Portion', 'Rate ni 100 tho divide chesi base meeda apply cheyyi. Kavalsindi aa portion maatrame.', (a, b) => (a * b) / 100, (a, b) => `${formatMoney(a)} × ${formatNum(b)}%`],
  g: ['Starting amount (₹)', 'Ending amount (₹)', 'Growth rate', 'Change ni starting amount tho polchu. Final amount denominator ga vaadithe answer maaruthundi.', (a, b) => ((b - a) / a) * 100, (a, b) => `(${formatMoney(b)} − ${formatMoney(a)}) ÷ ${formatMoney(a)} × 100`],
  d: ['Earlier value (₹)', 'Later value (₹)', 'Percentage fall', 'Old value nunchi new value theesi old value tho divide cheyyi. Fall ni positive percentage ga chupistham.', (a, b) => ((a - b) / a) * 100, (a, b) => `(${formatMoney(a)} − ${formatMoney(b)}) ÷ ${formatMoney(a)} × 100`],
  n: ['Total (₹)', 'Amount per unit (₹)', 'Units or periods', 'Total ni unit rate tho divide chesthe quantity leda duration vasthundi.', (a, b) => a / b, (a, b) => `${formatMoney(a)} ÷ ${formatMoney(b)}`],
  x: ['Amount (₹)', 'Reference (₹)', 'Multiple', 'Enni retlu ante direct ratio chaalu. Percentage laaga 100 tho multiply cheyyaku.', (a, b) => a / b, (a, b) => `${formatMoney(a)} ÷ ${formatMoney(b)}`],
  a: ['Base (₹)', 'Increase (%)', 'Growth factor', 'Original amount ki increase add cheyyi. Increase okkate final value kaadu.', (a, b) => a * (1 + b / 100), (a, b) => `${formatMoney(a)} × (1 + ${formatNum(b)}%)`],
  l: ['Base (₹)', 'Decrease (%)', 'Remaining value', 'Percentage thaggaka migilina amount kosam base ni remaining fraction tho multiply cheyyi.', (a, b) => a * (1 - b / 100), (a, b) => `${formatMoney(a)} × (1 − ${formatNum(b)}%)`],
  b: ['Future value (₹)', 'Rate (%)', 'Present value', 'One-year growth factor tho divide cheyyi. Final amount nunchi same percentage theeyadam exact reverse kaadu.', (a, b) => a / (1 + b / 100), (a, b) => `${formatMoney(a)} ÷ (1 + ${formatNum(b)}%)`],
});

function resultText(op, v) {
  if ('rgd'.includes(op)) return formatNum(v) + '%';
  if (op === 'x') return formatNum(v) + '×';
  if (op === 'n') return formatNum(v);
  return formatMoney(v);
}

export function solve(op, a, b) {
  const entry = Object.prototype.hasOwnProperty.call(MEASURES, op) ? MEASURES[op] : null;
  if (!entry) return null;
  const [, , term, hint, calc, formula] = entry;
  const value = calc(a, b);
  if (!Number.isFinite(value)) return null;
  const answer = resultText(op, value);
  const sep = Math.abs(value * 100 - Math.round(value * 100)) > 1e-6 ? ' ≈ ' : ' = ';
  return {
    value,
    term,
    answer,
    hint,
    formula: formula(a, b) + sep + answer,
  };
}
