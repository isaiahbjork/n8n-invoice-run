// Invoice numbers are assigned in exactly one place: after a person approves
// the run, in the "Number invoices" node, continuing from the highest number in
// the invoices table. Drafts, held invoices and declined runs never consume a
// number, so the sequence has no gaps.

/** @param {string} prefix @param {number} n */
export const formatInvoiceNo = (prefix, n) => `${prefix}${String(n).padStart(4, '0')}`;

/**
 * @template T
 * @param {T[]} invoices   Already in issue order (planRun sorts them)
 * @param {number} lastNumber  Highest number issued so far, 0 if none
 * @param {string} prefix
 * @returns {(T & { number: number, invoice_no: string })[]}
 */
export function assignNumbers(invoices, lastNumber, prefix) {
  if (!Number.isInteger(lastNumber) || lastNumber < 0) throw new Error(`last invoice number "${lastNumber}" is not a whole number`);
  return invoices.map((inv, i) => ({ ...inv, number: lastNumber + i + 1, invoice_no: formatInvoiceNo(prefix, lastNumber + i + 1) }));
}

/**
 * Checks a full list of issued numbers: they must be exactly 1..n.
 * @param {number[]} numbers
 */
export function sequenceProblems(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const problems = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n === sorted[i - 1]) problems.push(`${n} is used twice`);
    else if (n !== (i > 0 ? sorted[i - 1] + 1 : 1)) problems.push(`gap before ${n}`);
  });
  return problems;
}
