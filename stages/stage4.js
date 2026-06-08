/**
 * Stage 4: Brevo — Personalized Outreach Dispatch
 * POST https://api.brevo.com/v3/smtp/email
 */
"use strict";

const axios = require("axios");
const chalk = require("chalk");

const TAG    = chalk.yellow("[Brevo]");
const delay  = (ms) => new Promise((r) => setTimeout(r, ms));
const DELAY_MS = 1200;

function buildEmail(profile) {
  const firstName = profile.name?.split(" ")[0] || "there";

  // Use stored company name, fall back to capitalised domain stem
  const companyRaw = profile.company && profile.company !== profile.domain
    ? profile.company
    : profile.domain?.replace(/\.[^.]+$/, "") || "your company";
  const companyName = companyRaw.charAt(0).toUpperCase() + companyRaw.slice(1);

  const title = profile.title || "your role";

  const subject = (process.env.EMAIL_SUBJECT || "Quick question about {company}")
    .replace("{company}", companyName);

  const html = `
<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; font-size: 15px; color: #222; max-width: 600px; margin: 0 auto; padding: 20px;">
  <p>Hi ${firstName},</p>
  <p>I came across ${companyName} while researching companies doing interesting work in your space — and had to reach out.</p>
  <p>I'm Vikas, a full-stack engineer specialising in automation and growth systems. I've been building pipelines that eliminate the manual overhead of outreach and lead generation — work that's directly relevant to what you do as ${title}.</p>
  <p>I'd love to hear about the challenges your team is navigating right now. Even a 15-minute call would be valuable, and I'm happy to share what I've built if it's useful for you.</p>
  <p>Would any time this week work?</p>
  <p>Best,<br/><strong>Vikas</strong><br/><a href="mailto:vikas@vht2004.com">vikas@vht2004.com</a><br/><a href="https://vht2004.com">vht2004.com</a></p>
</body>
</html>`.trim();

  const text =
    `Hi ${firstName},\n\nI came across ${companyName} while researching companies doing interesting work in your space.\n\nI'm Vikas, a full-stack engineer specialising in automation and growth systems. I've been building pipelines that eliminate the manual overhead of outreach — directly relevant to your role as ${title}.\n\nI'd love to hear about the challenges your team is navigating. Even 15 minutes would be valuable, and I'm happy to share what I've built if it's useful.\n\nWould any time this week work?\n\nBest,\nVikas\nvikas@vht2004.com\nhttps://vht2004.com`;

  return { subject, html, text };
}

async function sendOne(profile, opts, maxRetries = 3) {
  const { token, senderName, senderEmail } = opts;
  const { subject, html, text } = buildEmail(profile);

  const body = {
    sender:      { name: senderName, email: senderEmail },
    to:          [{ email: profile.email, name: profile.name }],
    subject,
    htmlContent: html,
    textContent: text,
    tags:        ["outreach-pipeline"],
  };

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const { data } = await axios.post(
        "https://api.brevo.com/v3/smtp/email",
        body,
        {
          headers: { "Content-Type": "application/json", "api-key": token },
          timeout: 15_000,
        }
      );
      return { ok: true, msgId: data?.messageId, recipient: profile.email, name: profile.name };
    } catch (err) {
      const code = err.response?.status;
      if (code === 401) return { ok: false, recipient: profile.email, err: "Brevo auth failed" };
      if (code === 400) return { ok: false, recipient: profile.email, err: `Bad request: ${err.response?.data?.message}` };
      if (attempt < maxRetries) { await delay(DELAY_MS * attempt); continue; }
      return { ok: false, recipient: profile.email, err: err.response?.data?.message || err.message };
    }
  }
}

async function initStage4(recipients) {
  console.log(`\n${TAG} ${chalk.bold("Dispatching outreach emails …")}`);

  const token       = process.env.BREVO_API_KEY;
  const senderName  = process.env.BREVO_SENDER_NAME  || "Vikas";
  const senderEmail = process.env.SENDER_EMAIL        || process.env.BREVO_SENDER_EMAIL;

  if (!token)       throw new Error("BREVO_API_KEY is not set in .env");
  if (!senderEmail) throw new Error("SENDER_EMAIL is not set in .env");

  const opts    = { token, senderName, senderEmail };
  const sent    = [];
  const failed  = [];

  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    console.log(`${TAG} [${i + 1}/${recipients.length}] → ${chalk.green(r.email)} (${r.name})`);

    const result = await sendOne(r, opts);
    if (result.ok) {
      console.log(`${TAG}   ${chalk.green("✓ Sent")} — messageId: ${result.msgId}`);
      sent.push(result);
    } else {
      console.log(`${TAG}   ${chalk.red("✗ Failed")} — ${result.err}`);
      failed.push(result);
    }

    if (i < recipients.length - 1) await delay(DELAY_MS);
  }

  return { sent, failed };
}

module.exports = { initStage4 };