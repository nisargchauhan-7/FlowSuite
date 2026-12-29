// Verifies your Stripe TEST setup:  npm run stripe:check
// Checks the key is a test key, that Stripe accepts it, and lists the webhook endpoints it can see.
import Stripe from 'stripe';
import { env } from '../config/env.js';

const key = env.stripe.secretKey;
if (!key) {
  console.log('STRIPE_SECRET_KEY is not set, so billing runs in sandbox mode (no Stripe account needed).');
  console.log('To use Stripe test mode, put a key that starts with sk_test_ in your .env file. See docs/STRIPE_TEST_MODE.md.');
  process.exit(0);
}
if (!key.startsWith('sk_test_')) {
  console.error('This project only accepts Stripe TEST keys (sk_test_...). Refusing to continue.');
  process.exit(1);
}
const stripe = new Stripe(key);
try {
  const account = await stripe.accounts.retrieve();
  console.log(`OK  key accepted by Stripe (account ${account.id}, test mode)`);
  const hooks = await stripe.webhookEndpoints.list({ limit: 10 });
  console.log(`    webhook endpoints registered in the dashboard: ${hooks.data.length}`);
  console.log(env.stripe.webhookSecret ? 'OK  STRIPE_WEBHOOK_SECRET is set' : '!!  STRIPE_WEBHOOK_SECRET is empty: run "stripe listen" and copy the whsec_ value (see docs/STRIPE_TEST_MODE.md)');
} catch (e) {
  console.error('Stripe rejected the request:', e.message);
  process.exit(1);
}
