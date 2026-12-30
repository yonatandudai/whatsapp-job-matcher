import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

async function sendJobEmail(job) {
  // job: { title, reason, text, group, timestamp }
  const html = `
    <h3>${escapeHtml(job.title || "New relevant job posting")} ${fitStars(job.fit_score)}</h3>
    <p><b>Group:</b> ${escapeHtml(job.group)}<br/>
       <b>Time:</b> ${job.timestamp}</p>
    <p><b>Why matched:</b> ${escapeHtml(job.reason || "")}</p>
    <hr/>
    <pre style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(job.text)}</pre>
  `;

  await transporter.sendMail({
    from: process.env.GMAIL_USER,
    to: process.env.EMAIL_TO,
    subject: `Job match: ${job.title || "Relevant posting"}`,
    html,
  });
}

function digestHtml(jobs) {
  // Best fit first
  const sorted = [...jobs].sort((a, b) => (b.fit_score || 0) - (a.fit_score || 0));

  return sorted
    .map(
      (job) => `
      <h3>${escapeHtml(job.title || "Relevant posting")} ${fitStars(job.fit_score)}</h3>
      <p><b>Group:</b> ${escapeHtml(job.group)} &nbsp; <b>Time:</b> ${job.timestamp}</p>
      <p><i>${escapeHtml(job.reason || "")}</i></p>${locationsHtml(job.locations)}
      <pre style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(job.text)}</pre>
      <hr/>
    `
    )
    .join("\n");
}

// One line per city, for a job posted in several (the text below is one city's).
function locationsHtml(locations) {
  if (!locations) return "";
  const lines = locations.map(({ name, link }) => `<b>${escapeHtml(name)}:</b> ${escapeHtml(link)}`);
  return `<p>${lines.join("<br/>")}</p>`;
}

async function sendDigestEmail(jobs) {
  if (jobs.length === 0) return;

  await transporter.sendMail({
    from: process.env.GMAIL_USER,
    to: process.env.EMAIL_TO,
    subject: `Job digest: ${jobs.length} relevant posting(s)`,
    html: digestHtml(jobs),
  });
}

// Plain-text alert for problems the user has to fix (e.g. WhatsApp login
// expired), used by the unattended daily run.
async function sendAlertEmail(subject, text) {
  await transporter.sendMail({
    from: process.env.GMAIL_USER,
    to: process.env.EMAIL_TO,
    subject: `[Job filter] ${subject}`,
    text,
  });
}

function fitStars(score) {
  if (typeof score !== "number") return "";
  const n = Math.max(0, Math.min(5, Math.round(score)));
  return "⭐".repeat(n);
}

function escapeHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export { sendJobEmail, sendDigestEmail, sendAlertEmail, digestHtml };
