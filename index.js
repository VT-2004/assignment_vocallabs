/**
 * Outreach Pipeline — Orchestrator
 * Usage: node index.js <company.domain>
 */
"use strict";

require("dotenv").config();

const chalk      = require("chalk");
const readline   = require("readline-sync");

const { initStage1 } = require("./stages/stage1");
const { initStage2 } = require("./stages/stage2");
const { initStage3 } = require("./stages/stage3");
const { initStage4 } = require("./stages/stage4");

// ─── Helpers ─────────────────────────────────────────────────────────────────

function printHeader() {
  console.log(chalk.cyan("\n╔══════════════════════════════════════════════════╗"));
  console.log(chalk.cyan("║       AUTOMATED OUTREACH PIPELINE  v3.0          ║"));
  console.log(chalk.cyan("║   Ocean.io → Prospeo → Email Finder → Brevo      ║"));
  console.log(chalk.cyan("╚══════════════════════════════════════════════════╝\n"));
}

function printStage(n, label) {
  console.log(chalk.bold(`\n${"═".repeat(52)}`));
  console.log(chalk.bold(`  STAGE ${n}: ${label}`));
  console.log(chalk.bold(`${"═".repeat(52)}`));
}

function parseDomain(argv) {
  const raw = argv[2];
  if (!raw) {
    console.error(chalk.red("❌  No domain provided."));
    console.error(chalk.dim("    Usage: node index.js example.com\n"));
    process.exit(1);
  }
  const domain = raw.trim().toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  if (!domain.includes(".")) {
    console.error(chalk.red(`❌  "${raw}" is not a valid domain.\n`));
    process.exit(1);
  }
  return domain;
}

function approvalGate(leads) {
  console.log(chalk.yellow("\n╔══════════════════════════════════════════════════╗"));
  console.log(chalk.yellow("║              ✋  APPROVAL CHECKPOINT              ║"));
  console.log(chalk.yellow("╚══════════════════════════════════════════════════╝"));
  console.log(chalk.bold(`\n${leads.length} lead(s) queued for outreach:\n`));

  console.log(JSON.stringify(
    leads.map(p => ({
      name:    p.name,
      title:   p.title,
      email:   p.email,
      company: p.company || p.domain,
      status:  p.email_status,
    })),
    null, 2
  ));

  console.log(chalk.yellow("\n──────────────────────────────────────────────────"));
  console.log(chalk.bold("These contacts will receive personalised outreach emails."));
  console.log(chalk.yellow("──────────────────────────────────────────────────\n"));

  const answer = readline.question(chalk.bold("Confirm and send? (yes / no): "))
    .trim().toLowerCase();

  if (answer !== "yes" && answer !== "y") {
    console.log(chalk.red("\n⊘  Aborted — no emails sent.\n"));
    process.exit(0);
  }
}

// ─── Pipeline ────────────────────────────────────────────────────────────────

async function run() {
  printHeader();

  const seedDomain = parseDomain(process.argv);
  console.log(chalk.bold(`Seed domain : ${chalk.green(seedDomain)}\n`));

  // ── Stage 1: Lookalike Discovery ──────────────────────────────────────────
  printStage(1, "Ocean.io — Lookalike Company Discovery");
  let companies;
  try {
    companies = await initStage1(seedDomain);
  } catch (err) {
    console.error(chalk.red(`\n✗ Stage 1 failed: ${err.message}`));
    process.exit(1);
  }
  if (!companies?.length) {
    console.error(chalk.red("\n✗ No lookalike companies found. Exiting."));
    process.exit(1);
  }

  // ── Stage 2: Decision-Maker Identification ────────────────────────────────
  printStage(2, "Prospeo — Decision-Maker Identification");
  let executives;
  try {
    executives = await initStage2(companies);
  } catch (err) {
    console.error(chalk.red(`\n✗ Stage 2 failed: ${err.message}`));
    process.exit(1);
  }
  if (!executives?.length) {
    console.error(chalk.red("\n✗ No decision-makers found. Exiting."));
    process.exit(1);
  }

  // ── Stage 3: Email Resolution ─────────────────────────────────────────────
  printStage(3, "Prospeo Email Finder — Work Email Resolution");
  let enriched;
  try {
    enriched = await initStage3(executives);
  } catch (err) {
    console.error(chalk.red(`\n✗ Stage 3 failed: ${err.message}`));
    process.exit(1);
  }

  // Deduplicate emails, exclude contacts without one
  const seenEmails = new Set();
  const qualified  = (enriched || []).filter(p => {
    if (!p.email) return false;
    if (seenEmails.has(p.email)) return false;
    seenEmails.add(p.email);
    return true;
  });

  const skipped = (enriched?.length ?? 0) - qualified.length;
  if (skipped > 0) {
    console.log(chalk.yellow(`\n⚠  ${skipped} contact(s) excluded (no email or duplicate).`));
  }

  if (!qualified.length) {
    console.log(chalk.yellow("\n⚠  No verified emails — pipeline stopping before Stage 4."));
    console.log(chalk.dim("   Tip: Check Prospeo credits or try a different seed domain.\n"));
    printSummary(companies.length, executives.length, 0, 0, 0);
    process.exit(0);
  }

  // ── Approval Gate ─────────────────────────────────────────────────────────
  approvalGate(qualified);

  // ── Stage 4: Email Dispatch ───────────────────────────────────────────────
  printStage(4, "Brevo — Outreach Email Dispatch");
  let results;
  try {
    results = await initStage4(qualified);
  } catch (err) {
    console.error(chalk.red(`\n✗ Stage 4 failed: ${err.message}`));
    process.exit(1);
  }

  // ── Final Summary ─────────────────────────────────────────────────────────
  printSummary(
    companies.length,
    executives.length,
    qualified.length,
    results.sent.length,
    results.failed.length
  );
}

function printSummary(domains, execs, emails, sent, failed) {
  console.log(chalk.cyan("\n╔══════════════════════════════════════════════════╗"));
  console.log(chalk.cyan("║              PIPELINE SUMMARY                    ║"));
  console.log(chalk.cyan("╚══════════════════════════════════════════════════╝"));
  console.log(`
  ${chalk.green("✓")} Lookalike domains found  : ${chalk.bold(domains)}
  ${chalk.green("✓")} Decision-makers found    : ${chalk.bold(execs)}
  ${chalk.green("✓")} Emails resolved          : ${chalk.bold(emails)}
  ${chalk.green("✓")} Outreach emails sent     : ${chalk.bold(sent)}
  ${chalk.red("✗")} Failed deliveries         : ${chalk.bold(failed)}
  `);
}

run().catch(err => {
  console.error(chalk.red(`\n💥 Unexpected error: ${err.message}`));
  process.exit(1);
});