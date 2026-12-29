// Small RFC 4180 CSV parser: quoted fields, escaped quotes (""), commas and newlines inside quotes, CRLF, BOM.
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const SYNONYMS = {
  name: ['name', 'full name', 'fullname', 'customer', 'customer name', 'contact', 'contact name'],
  email: ['email', 'e-mail', 'email address', 'mail'],
  phone: ['phone', 'phone number', 'mobile', 'tel', 'telephone'],
  company: ['company', 'organization', 'organisation', 'business', 'company name'],
  notes: ['notes', 'note', 'comments', 'comment', 'description'],
};
export const FIELDS = Object.keys(SYNONYMS);

// Turn parsed rows into [{ name, email, ... }] using the header row. Unknown columns are ignored.
export function rowsToCustomers(rows) {
  if (rows.length < 2) return { customers: [], mapped: {}, missingName: true };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const mapped = {};
  for (const f of FIELDS) {
    const idx = header.findIndex((h) => SYNONYMS[f].includes(h));
    if (idx >= 0) mapped[f] = idx;
  }
  const customers = rows.slice(1).map((r) => Object.fromEntries(Object.entries(mapped).map(([f, idx]) => [f, (r[idx] ?? '').trim()])));
  return { customers, mapped, missingName: mapped.name === undefined };
}

export const CSV_TEMPLATE = 'name,email,phone,company,notes\nAsha Patel,asha@example.com,+91 98765 43210,Patel Studio,Prefers email\n';
