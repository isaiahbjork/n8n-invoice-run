// The firm's billing settings. Everything a bookkeeper would sign off on lives
// here or in the Data Tables (clients, VAT codes), never inside a node.

/**
 * @typedef {object} Firm
 * @property {string} name            Trading name on the PDF
 * @property {string} legalName       Registered name in the footer
 * @property {string[]} address
 * @property {string} vatNumber
 * @property {string} fromEmail       Sender for invoices and reminders
 * @property {string} financeEmail    Approver, and where alerts go
 * @property {string} payUrl          Prefix for the per-invoice payment link
 * @property {Record<string, string[]>} bank  Payment details per invoice currency
 */

/**
 * @typedef {object} BillingConfig
 * @property {Firm} firm
 * @property {string} invoicePrefix   "MF-" gives MF-0001, MF-0002, ...
 * @property {string} baseCurrency    Currency of the books
 * @property {string[]} currencies    Currencies clients may be billed in
 * @property {number[]} reminderStages Days past due for reminders 1, 2, 3
 * @property {number} approvalWaitHours How long a run waits for approval before it expires
 */

/** @type {BillingConfig} */
export const CONFIG = {
  firm: {
    name: 'Marlow Finch',
    legalName: 'Marlow Finch Studio Ltd',
    address: ['Unit 4, Fenwick Yard', 'London E2 9QR', 'United Kingdom'],
    vatNumber: 'GB 284 7719 02',
    fromEmail: 'accounts@marlowfinch.test',
    financeEmail: 'finance@marlowfinch.test',
    payUrl: 'https://pay.marlowfinch.test/',
    bank: {
      // Documentation sample account numbers, not real accounts.
      GBP: ['Sort code 60-16-13', 'Account 31926819', 'Marlow Finch Studio Ltd'],
      USD: ['ACH routing 110000000', 'Account 000123456789', 'Marlow Finch Studio Ltd'],
      EUR: ['IBAN DE89 3704 0044 0532 0130 00', 'Marlow Finch Studio Ltd'],
    },
  },
  invoicePrefix: 'MF-',
  baseCurrency: 'GBP',
  currencies: ['GBP', 'USD', 'EUR'],
  reminderStages: [7, 14, 30],
  approvalWaitHours: 72,
};

/**
 * Fails loudly on a config that would produce wrong documents.
 * @param {BillingConfig} config
 * @returns {BillingConfig}
 */
export function checkConfig(config) {
  const problems = [];
  if (!/^[A-Z]+-?$/.test(config.invoicePrefix)) problems.push('invoicePrefix must be capital letters, optionally ending in "-"');
  if (!config.currencies.includes(config.baseCurrency)) problems.push('baseCurrency must be one of currencies');
  for (const c of config.currencies) if (!config.firm.bank[c]) problems.push(`no bank details for ${c}`);
  const stages = config.reminderStages;
  if (!stages.length || stages.some((s, i) => !Number.isInteger(s) || s <= 0 || (i && s <= stages[i - 1]))) {
    problems.push('reminderStages must be increasing whole days, e.g. [7, 14, 30]');
  }
  if (problems.length) throw new Error(`Billing config: ${problems.join('; ')}`);
  return config;
}
