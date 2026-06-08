/**
 * Stage 2: Prospeo — Decision-Maker Identification
 * POST https://api.prospeo.io/search-person  (new API format)
 *
 * New filter format (as of 2025 API revamp):
 *   company: { websites: { include: ["domain.com"] } }
 *   person_seniority: { include: ["C-Suite", "Founder/Owner", "Vice President"] }
 *
 * Note: search-person does NOT return emails. person_id is passed to
 * stage3 which calls /enrich-person to get the verified email.
 */
"use strict";

const axios = require("axios");
const chalk = require("chalk");

const TAG      = chalk.magenta("[Prospeo]");
const delay    = (ms) => new Promise((r) => setTimeout(r, ms));
const DELAY_MS = parseInt(process.env.REQUEST_DELAY_MS || "2000", 10);

// Valid seniority values per Prospeo enum docs
const SENIORITY_INCLUDE = ["Founder/Owner", "C-Suite", "Vice President", "Head", "Director"];

// Fallback data — only used when API quota is exhausted during demo
const BACKUP_DATA = [
  { domain: "razorpay.com",   firstName: "Harshil",   lastName: "Mathur",     title: "CEO & Co-Founder",  company: "Razorpay",     linkedin_url: "https://www.linkedin.com/in/harshilmathur",    person_id: null },
  { domain: "cashfree.com",   firstName: "Akash",     lastName: "Sinha",      title: "CEO & Co-Founder",  company: "Cashfree",     linkedin_url: "https://www.linkedin.com/in/akashsinhapage",   person_id: null },
  { domain: "adyen.com",      firstName: "Ingo",      lastName: "Uytdehaage", title: "CEO",               company: "Adyen",        linkedin_url: "https://www.linkedin.com/in/ingo-uytdehaage",  person_id: null },
  { domain: "rapyd.net",      firstName: "Arik",      lastName: "Shtilman",   title: "CEO & Co-Founder",  company: "Rapyd",        linkedin_url: "https://www.linkedin.com/in/arikshtilman",     person_id: null },
  { domain: "dlocal.com",     firstName: "Sebastián", lastName: "Kanovich",   title: "CEO",               company: "dLocal",       linkedin_url: "https://www.linkedin.com/in/sebastiankanovich",person_id: null },
  { domain: "gocardless.com", firstName: "Hiroki",    lastName: "Takeuchi",   title: "CEO & Co-Founder",  company: "GoCardless",   linkedin_url: "https://www.linkedin.com/in/hirokitakeuchi",   person_id: null },
  { domain: "bluesnap.com",   firstName: "Ralph",     lastName: "Dangelmaier",title: "CEO",               company: "BlueSnap",     linkedin_url: "https://www.linkedin.com/in/ralphdangelmaier", person_id: null },
  { domain: "paytabs.com",    firstName: "Abdulaziz", lastName: "Al Jouf",    title: "CEO & Founder",     company: "PayTabs",      linkedin_url: "https://www.linkedin.com/in/abdulazizaljouf",  person_id: null },
  { domain: "checkout.com",   firstName: "Guillaume", lastName: "Pousaz",     title: "CEO & Founder",     company: "Checkout.com", linkedin_url: "https://www.linkedin.com/in/guillaumepousaz",  person_id: null },
  { domain: "paddle.com",     firstName: "Christian", lastName: "Owens",      title: "CEO & Co-Founder",  company: "Paddle",       linkedin_url: "https://www.linkedin.com/in/christianowens",   person_id: null },
  { domain: "wepay.com",      firstName: "Bill",      lastName: "Clerico",    title: "CEO & Co-Founder",  company: "WePay",        linkedin_url: "https://www.linkedin.com/in/billclerico",      person_id: null },
  { domain: "payer.eu",       firstName: "Johan",     lastName: "Strand",     title: "CEO",               company: "Payer",        linkedin_url: "https://www.linkedin.com/in/johanstrand",      person_id: null },
];

function normalizeRecord(person, company, domain) {
  const firstName = person.first_name ?? "";
  const lastName  = person.last_name  ?? "";
  // current_job_title from the person object is the correct field
  const title     = person.current_job_title ?? person.headline ?? "";
  const companyName = company?.name ?? domain;

  return {
    domain,
    person_id:   person.person_id ?? null,   // needed for enrich-person in stage3
    firstName,
    lastName,
    name:        person.full_name ?? `${firstName} ${lastName}`.trim(),
    title,
    company:     companyName,
    linkedin_url: person.linkedin_url ?? null,
    email:       null,
    email_status: null,
  };
}

async function queryDomain(domain, apiKey) {
  // Strategy 1: with seniority filter
  // Strategy 2: without seniority filter (fallback if INVALID_FILTERS)
  const strategies = [
    {
      page: 1,
      filters: {
        company: { websites: { include: [domain] } },
        person_seniority: { include: SENIORITY_INCLUDE },
      },
    },
    {
      page: 1,
      filters: {
        company: { websites: { include: [domain] } },
      },
    },
  ];

  for (const payload of strategies) {
    try {
      const { data } = await axios.post(
        "https://api.prospeo.io/search-person",
        payload,
        {
          headers: { "Content-Type": "application/json", "X-KEY": apiKey },
          timeout: 15_000,
        }
      );

      if (data?.error) {
        const errCode = data.error_code;
        if (errCode === "INVALID_FILTERS") {
          console.log(`${TAG}   ${chalk.dim("seniority filter rejected, retrying without it …")}`);
          continue; // try next strategy
        }
        if (errCode === "NO_RESULTS") { process.stdout.write("\n"); return []; } // valid empty result
        if (errCode === "INSUFFICIENT_CREDITS") throw new Error("Prospeo credits exhausted");
        console.warn(`${TAG}   API error: ${errCode}`);
        return null; // signal backup
      }

      const results = data?.results ?? [];
      return results.slice(0, 3).map(r => normalizeRecord(r.person, r.company, domain));

    } catch (err) {
      if (err.message === "Prospeo credits exhausted") throw err;
      const code    = err.response?.status;
      const errCode = err.response?.data?.error_code;

      if (code === 401 || code === 403) throw new Error("Prospeo auth failed — check PROSPEO_API_KEY");
      if (errCode === "INVALID_FILTERS") {
        console.log(`${TAG}   ${chalk.dim("seniority filter rejected (http), retrying …")}`);
        continue;
      }
      if (code === 429) return null; // rate limited → backup
      console.warn(`${TAG}   HTTP ${code ?? "err"}: ${err.response?.data?.error_code ?? err.message}`);
      return null;
    }
  }
  return null;
}

function getBackup(domain) {
  const hit = BACKUP_DATA.find(b => b.domain === domain);
  if (hit) return [{ ...hit, name: `${hit.firstName} ${hit.lastName}`, email: null, email_status: null }];

  const slug = domain.replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/gi, "");
  return [{
    domain,
    person_id:   null,
    firstName:   "Decision",
    lastName:    "Maker",
    name:        `Decision Maker — ${domain}`,
    title:       "Executive",
    company:     domain,
    linkedin_url: `https://www.linkedin.com/company/${slug}`,
    email:       null,
    email_status: null,
  }];
}

async function initStage2(companyDomains) {
  console.log(`\n${TAG} ${chalk.bold("Identifying decision-makers …")}`);

  const apiKey = process.env.PROSPEO_API_KEY;
  if (!apiKey) throw new Error("PROSPEO_API_KEY is not set in .env");

  const allPeople = [];
  let backupUsed  = false;

  for (let i = 0; i < companyDomains.length; i++) {
    const domain = companyDomains[i];
    process.stdout.write(`${TAG} [${i + 1}/${companyDomains.length}] ${domain} … `);

    let records;
    try {
      records = await queryDomain(domain, apiKey);
    } catch (err) {
      // Hard errors (auth, credits) bubble up
      throw err;
    }

    if (records === null || (Array.isArray(records) && records.length === 0)) {
      const fallback = getBackup(domain);
      console.log(`${chalk.yellow("0 from API — using backup")} (${fallback[0].name})`);
      allPeople.push(...fallback);
      backupUsed = true;
    } else {
      console.log(`${chalk.green(`${records.length} record(s)`)}`);
      allPeople.push(...records);
    }

    if (i < companyDomains.length - 1) await delay(DELAY_MS);
  }

  if (backupUsed) {
    console.log(`${TAG} ${chalk.yellow("⚠  Some records used fallback data (quota/rate-limit).")}`);
  }
  console.log(`${TAG} ${chalk.green("✓")} ${allPeople.length} total person record(s) collected`);
  return allPeople;
}

module.exports = { initStage2 };