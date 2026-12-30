import { Resend } from "resend";
import { isProduction, requireEnv } from "./env";

type Mail = { to: string; subject: string; lines: string[]; action?: { label: string; url: string } };

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function html({ lines, action }: Mail) {
  const paragraphs = lines.map((line) => `<p style="margin:0 0 16px">${escape(line)}</p>`).join("");
  const button = action
    ? `<p style="margin:24px 0"><a href="${escape(action.url)}" style="background:#F06B3A;color:#1C0B04;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escape(action.label)}</a></p>`
    : "";
  return `<div style="font-family:Inter,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#141414;max-width:480px;margin:0 auto;padding:32px 16px"><p style="font-weight:700;font-size:18px;margin:0 0 24px">Async Projects</p>${paragraphs}${button}</div>`;
}

export async function sendMail(mail: Mail) {
  const text = [...mail.lines, ...(mail.action ? [`${mail.action.label}: ${mail.action.url}`] : [])].join("\n\n");
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey && !isProduction) {
    // Local development only. A production server never logs a sign-in link.
    console.log(`\n--- Email to ${mail.to}: ${mail.subject}\n${text}\n---\n`);
    return;
  }
  const { error } = await new Resend(requireEnv("RESEND_API_KEY")).emails.send({
    from: requireEnv("EMAIL_FROM"),
    to: mail.to,
    subject: mail.subject.replace(/\s+/g, " "),
    text,
    html: html(mail),
  });
  if (error) throw new Error(`Resend rejected an email: ${error.message}`);
}
