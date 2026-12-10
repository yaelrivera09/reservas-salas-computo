import nodemailer from 'nodemailer';
import { config } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Sin SMTP configurado (desarrollo): el correo se imprime en la consola de la API. */
class ConsoleMailer implements Mailer {
  async send(mail: Mail) {
    console.log(
      `\n──── CORREO (modo desarrollo: no hay SMTP configurado) ────\nPara: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text}\n────────────────────────────────────────────────────────\n`,
    );
  }
}

class SmtpMailer implements Mailer {
  private transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });

  async send(mail: Mail) {
    await this.transport.sendMail({ from: config.smtp.from, ...mail });
  }
}

let current: Mailer = config.smtp.host ? new SmtpMailer() : new ConsoleMailer();

export const mailer: Mailer = { send: (mail) => current.send(mail) };

/** Permite sustituir el transporte (los tests registran los correos en lugar de enviarlos). */
export function setMailer(m: Mailer) {
  current = m;
}
