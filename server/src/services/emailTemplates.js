import { env } from '../config/env.js';

// Plain, table-free HTML that renders well in every client, using only the FlowSuite palette.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout({ title, intro, buttonLabel, url, outro }) {
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#e9e8f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1d20">
<div style="max-width:520px;margin:0 auto;background:#f2f4f1;border-radius:20px;padding:32px">
<p style="margin:0 0 20px;font-weight:800;font-size:18px">FlowSuite</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${esc(title)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6">${esc(intro)}</p>
${url ? `<p style="margin:0 0 24px"><a href="${esc(url)}" style="display:inline-block;background:#f5b69e;color:#1c1d20;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">${esc(buttonLabel)}</a></p>
<p style="margin:0 0 8px;font-size:12px;color:#55565a">Or paste this link into your browser:<br><a href="${esc(url)}" style="color:#55565a;word-break:break-all">${esc(url)}</a></p>` : ''}
${outro ? `<p style="margin:16px 0 0;font-size:13px;color:#55565a;line-height:1.5">${esc(outro)}</p>` : ''}
</div></body></html>`;
  const text = [title, '', intro, url ? `\n${buttonLabel}: ${url}` : '', outro ? `\n${outro}` : ''].join('\n').trim();
  return { html, text };
}

export const verifyEmail = ({ name, url }) => ({
  subject: 'Confirm your email for FlowSuite',
  ...layout({
    title: `Welcome, ${name}`,
    intro: 'Confirm your email address to finish setting up your FlowSuite workspace.',
    buttonLabel: 'Confirm email',
    url,
    outro: `This link works for ${env.verifyTtlHours} hours. If you did not create an account you can ignore this message.`,
  }),
});

export const resetPassword = ({ name, url }) => ({
  subject: 'Reset your FlowSuite password',
  ...layout({
    title: 'Reset your password',
    intro: `Hi ${name}, we received a request to reset your password. The link is valid for ${env.resetTtlMin} minutes and works once.`,
    buttonLabel: 'Choose a new password',
    url,
    outro: 'If you did not ask for this, nothing changes and you can ignore this message.',
  }),
});

export const invite = ({ organizationName, invitedBy, role, url }) => ({
  subject: `${invitedBy} invited you to ${organizationName} on FlowSuite`,
  ...layout({
    title: `Join ${organizationName}`,
    intro: `${invitedBy} invited you to join the ${organizationName} workspace as ${role}.`,
    buttonLabel: 'Accept invitation',
    url,
    outro: `This invitation expires in ${env.inviteTtlDays} days.`,
  }),
});

export const paymentFailed = ({ organizationName, plan, graceEnds }) => ({
  subject: `Payment failed for ${organizationName}`,
  ...layout({
    title: 'Your payment did not go through',
    intro: `We could not renew the ${plan} plan for ${organizationName}. Update your payment method before ${graceEnds} to keep your ${plan} features.`,
    buttonLabel: 'Open billing',
    url: `${env.appUrl}/billing`,
  }),
});

export const taskAssigned = ({ title, assignedBy, projectUrl }) => ({
  subject: `New task: ${title}`,
  ...layout({
    title: 'A task was assigned to you',
    intro: `${assignedBy} assigned you "${title}".`,
    buttonLabel: 'Open project',
    url: projectUrl,
  }),
});
