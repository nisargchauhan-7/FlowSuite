import { env } from '../config/env.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { EmailVerification } from '../models/index.js';
import { verifyEmail } from './emailTemplates.js';
import { sendMailInBackground } from './mailer.js';

// Creates a confirmation link for the user's email address and emails it. Returns the link so
// development setups without SMTP can still show it on screen (see EXPOSE_DEV_LINKS).
export async function sendVerification(user) {
  const raw = randomToken(32);
  await EmailVerification.create({ userId: user._id, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + env.verifyTtlHours * 3600000) });
  const url = `${env.appUrl}/verify-email?token=${raw}`;
  sendMailInBackground({ to: user.email, ...verifyEmail({ name: user.name.split(' ')[0], url }) });
  return url;
}
