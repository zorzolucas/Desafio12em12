import { Resend } from 'resend';
import type { Logger, Mailer, MailMessage } from '../ports.ts';

export class ResendMailer implements Mailer {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(message: MailMessage) {
    const { error } = await this.client.emails.send({ from: this.from, ...message });
    if (error) throw new Error(`Resend: ${error.message}`);
  }
}

/** Desenvolvimento: imprime o e-mail no console em vez de enviar. */
export class ConsoleMailer implements Mailer {
  constructor(private readonly log: Logger) {}
  async send(message: MailMessage) {
    this.log.info(`[e-mail para ${message.to}] ${message.subject}\n${message.text}`);
  }
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function verificationEmail(to: string, url: string): MailMessage {
  return {
    to,
    subject: 'Confirme seu e-mail no 12 for 12',
    text: `Confirme seu e-mail para recomendar jogos e comentar nos painéis dos seus amigos:\n${url}`,
    html: `<p>Confirme seu e-mail para recomendar jogos e comentar nos painéis dos seus amigos.</p><p><a href="${escapeHtml(url)}">Confirmar e-mail</a></p>`,
  };
}

export function resetPasswordEmail(to: string, url: string): MailMessage {
  return {
    to,
    subject: 'Redefinir sua senha no 12 for 12',
    text: `Alguém pediu para redefinir a sua senha. Se foi você, use o link:\n${url}\nSe não foi, ignore este e-mail.`,
    html: `<p>Alguém pediu para redefinir a sua senha. Se foi você, use o link abaixo.</p><p><a href="${escapeHtml(url)}">Redefinir senha</a></p><p>Se não foi, ignore este e-mail.</p>`,
  };
}
