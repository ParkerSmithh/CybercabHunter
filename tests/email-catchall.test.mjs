// Email Routing sends the catch-all (every address at the domain except the
// literal receipts@ rule, which also goes to this Worker) to handleIncomingEmail,
// because riders' private forwarding addresses (u_<token>@) can't be matched
// by a Cloudflare rule. So the handler alone decides what is accepted:
// only an ACTIVE rider token. Everything else is rejected at the SMTP level
// before the message is read, and nothing is stored or forwarded.
// Real SQL (node:sqlite + the project's migrations); no network.
// Run: node tests/email-catchall.test.mjs

import { makeEnv, makeCheck } from './helpers/env.mjs';
import { receiptBody, eml } from './helpers/receipts.mjs';
import { handleIncomingEmail } from '../worker/receipt-ingestion.js';
import { db } from '../worker/db.js';

const t = makeCheck();
const { check } = t;
const DOMAIN = 'cybercabhunter.com';

// Like Cloudflare's ForwardableEmailMessage: records rejections, whether the
// body was read, and any forward/reply attempt (the handler must never make one).
function message(to, raw, { rawSize } = {}) {
  const m = { to, from: 'someone@example.net', rawSize: rawSize ?? raw.length, rejections: [], bodyRead: false, forwarded: [], replied: [] };
  Object.defineProperty(m, 'raw', { get() { m.bodyRead = true; return raw; } });
  m.setReject = reason => m.rejections.push(reason);
  m.forward = async address => { m.forwarded.push(address); };
  m.reply = async msg => { m.replied.push(msg); };
  return m;
}
const counts = d1 => Object.fromEntries(['receipt_ingestions', 'ride_sync_runs', 'submissions', 'trips'].map(tb => [tb, d1.query(`SELECT COUNT(*) n FROM ${tb}`)[0].n]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('1. Addresses that are not an active rider token: rejected unread, nothing stored');
{
  const ctx = await makeEnv({ users: ['rider', 'gone', 'rotated'], domain: DOMAIN });
  const revokedAddr = ctx.addressFor('gone');
  ctx.d1.query(`UPDATE receipt_ingestion_addresses SET status = 'revoked', revoked_at = datetime('now') WHERE user_id = 'gone'`);
  const oldAddr = ctx.addressFor('rotated');
  await db.rotateReceiptIngestionAddress(ctx.d1, 'rotated');
  const before = counts(ctx.d1);
  const body = eml({ to: 'x', body: receiptBody() });
  const cases = [
    ['receipts@ (the literal rule)', `receipts@${DOMAIN}`],
    ['postmaster@', `postmaster@${DOMAIN}`],
    ['an arbitrary name (spam target)', `sales@${DOMAIN}`],
    ['u_ with an unknown token', `u_${'0'.repeat(32)}@${DOMAIN}`],
    ['u_ with invalid characters', `u_abc-def@${DOMAIN}`],
    ['u_ with nothing after it', `u_@${DOMAIN}`],
    ['a token without the u_ prefix', `${ctx.tokens.rider}@${DOMAIN}`],
    ['a revoked address', revokedAddr],
    ['a rotated (old) address', oldAddr],
    ['an empty recipient', '']
  ];
  for (const [label, to] of cases) {
    const m = message(to, body);
    await handleIncomingEmail(m, ctx.env);
    check(`${label}: rejected "Unknown recipient", body never read, not forwarded or replied to`, same(m.rejections, ['Unknown recipient']) && !m.bodyRead && !m.forwarded.length && !m.replied.length);
  }
  check('...and not one row was written for any of them', same(counts(ctx.d1), before));
  const huge = message(`junk@${DOMAIN}`, body, { rawSize: 50 * 1024 * 1024 });
  await handleIncomingEmail(huge, ctx.env);
  check('an oversized message to an unknown address: rejected on the address first, unread, nothing stored', same(huge.rejections, ['Unknown recipient']) && !huge.bodyRead && same(counts(ctx.d1), before));
}

console.log('2. An active rider token is the only thing accepted');
{
  const ctx = await makeEnv({ users: ['rider'], domain: DOMAIN });
  const to = ctx.addressFor('rider');
  const big = message(to, eml({ to, body: receiptBody() }), { rawSize: 11 * 1024 * 1024 });
  await handleIncomingEmail(big, ctx.env);
  check('oversized mail to a real address: rejected "Message too large" before parsing, only the rejection logged', same(big.rejections, ['Message too large']) && !big.bodyRead && counts(ctx.d1).trips === 0 && ctx.d1.query(`SELECT error_code FROM receipt_ingestions`)[0].error_code === 'message_too_large');
  const junk = message(to, eml({ to, from: 'news@example.com', subject: 'Win a prize', body: 'Unrelated newsletter text.' }));
  await handleIncomingEmail(junk, ctx.env);
  check('a non-receipt to a real address: no ride, no submission, not forwarded', counts(ctx.d1).trips === 0 && counts(ctx.d1).submissions === 0 && !junk.forwarded.length && !junk.replied.length);
  const stored = ctx.d1.query(`SELECT * FROM receipt_ingestions ORDER BY created_at DESC LIMIT 1`)[0];
  check('...only an outcome row is kept (no message body or headers stored)', stored && !Object.entries(stored).some(([k, v]) => typeof v === 'string' && /Unrelated newsletter|Win a prize/.test(v)));
  const ok = message(to, eml({ to, body: receiptBody() }));
  await handleIncomingEmail(ok, ctx.env);
  check('a Tesla receipt to the active address: accepted (no rejection) and becomes one ride', !ok.rejections.length && counts(ctx.d1).trips === 1);
}

t.finish();
