import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

// Email never blocks or breaks a request: failures are logged and the caller carries on.
// With no SMTP_HOST configured, messages are logged (subject + recipient only) instead of sent.
let transport;
const getTransport = () =>
  (transport ??= nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    ...(env.smtp.user ? { auth: { user: env.smtp.user, pass: env.smtp.pass } } : {}),
  }));

export const mailEnabled = () => Boolean(env.smtp.host);

export async function sendMail({ to, subject, text, html }) {
  if (!mailEnabled()) {
    logger.info('email skipped (SMTP_HOST not set)', { to, subject });
    return { sent: false, reason: 'no-smtp' };
  }
  try {
    await getTransport().sendMail({ from: env.smtp.from, to, subject, text, html });
    logger.info('email sent', { to, subject });
    return { sent: true };
  } catch (error) {
    logger.error('email failed', { to, subject, error });
    return { sent: false, reason: 'error' };
  }
}

// Fire-and-forget wrapper for request handlers.
export const sendMailInBackground = (message) => {
  sendMail(message).catch(() => {});
};
