import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from './env';
import { Refusal } from './http';

export interface Mail {
  to: string;
  subject: string;
  /** One paragraph per entry. */
  lines: string[];
  code?: string;
  link?: { label: string; url: string };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function html(mail: Mail): string {
  const p = mail.lines.map((l) => `<p style="margin:0 0 16px">${escape(l)}</p>`).join('');
  const code = mail.code
    ? `<p style="margin:0 0 16px;font-size:34px;font-weight:700;letter-spacing:8px;color:#174e39">${escape(mail.code)}</p>`
    : '';
  const link = mail.link
    ? `<p style="margin:24px 0 0"><a href="${escape(mail.link.url)}" style="background:#174e39;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:13px;display:inline-block">${escape(mail.link.label)}</a></p>`
    : '';
  return `<div style="background:#f9f9f4;padding:32px"><div style="max-width:480px;margin:auto;background:#fff;border-radius:20px;padding:32px;font:16px/1.6 'DM Sans',Helvetica,Arial,sans-serif;color:#193a30"><p style="margin:0 0 20px;font:700 24px Georgia,serif">My Daily Frog</p>${code}${p}${link}</div></div>`;
}

function plainText(mail: Mail): string {
  return [mail.code, ...mail.lines, mail.link && `${mail.link.label}: ${mail.link.url}`].filter(Boolean).join('\n\n');
}

export class Mailer {
  private smtp: Transporter | null;

  constructor(private env: Env) {
    this.smtp = env.mail.smtpUrl ? nodemailer.createTransport(env.mail.smtpUrl) : null;
  }

  get ready(): boolean {
    return Boolean(this.smtp || this.env.mail.resendKey);
  }

  /** Sends, or throws a message the person can act on. */
  async send(mail: Mail): Promise<void> {
    if (this.smtp) {
      await this.smtp.sendMail({ from: this.env.mail.from, to: mail.to, subject: mail.subject, text: plainText(mail), html: html(mail) });
      return;
    }
    if (this.env.mail.resendKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.env.mail.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: this.env.mail.from, to: [mail.to], subject: mail.subject, text: plainText(mail), html: html(mail) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
      return;
    }
    throw new Refusal(503, 'This server cannot send email yet. Its owner needs to set RESEND_API_KEY or SMTP_URL.', 'no_mail');
  }

  /** For mail that should never stop what the person was doing. */
  async trySend(mail: Mail): Promise<boolean> {
    if (!this.ready) return false;
    try {
      await this.send(mail);
      return true;
    } catch (error) {
      console.error('Mail was not sent:', error instanceof Error ? error.message : error);
      return false;
    }
  }
}
