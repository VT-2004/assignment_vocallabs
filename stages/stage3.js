/**
 * Stage 3: Email Resolution — Prospeo /enrich-person
 * (Replaces deprecated /email-finder, removed March 2025)
 *
 * Two matching strategies per contact:
 *   1. person_id (from Stage 2 search results) — most accurate
 *   2. full_name + company_website — fallback when no person_id
 *
 * POST https://api.prospeo.io/enrich-person
 * Headers: X-KEY: <api_key>
 * Body: { only_verified_email: true, data: { ... } }
 *
 * Response email is at: data.person.email.email
 */
"use strict";

const axios = require("axios");
const chalk = require("chalk");

const TAG      = chalk.blue("[EmailFinder]");
const delay    = (ms) => new Promise((r) => setTimeout(r, ms));
const DELAY_MS = parseInt(process.env.REQUEST_DELAY_MS || "1500", 10);

async function enrichPerson(profile, apiKey, retries = 2) {
  // Build the best possible data payload from what Stage 2 gave us
  const data = {};

  if (profile.person_id) {
    // Best case: use person_id directly — zero ambiguity
    data.person_id = profile.person_id;
  } else if (profile.linkedin_url) {
    // Second best: LinkedIn URL
    data.linkedin_url = profile.linkedin_url;
  } else if (profile.firstName && profile.lastName && profile.domain) {
    // Third: name + company website
    data.first_name      = profile.firstName;
    data.last_name       = profile.lastName;
    data.company_website = profile.domain;
    if (profile.company && profile.company !== profile.domain) {
      data.company_name = profile.company;
    }
  } else if (profile.name && profile.domain) {
    // Last resort: full_name + website
    data.full_name       = profile.name;
    data.company_website = profile.domain;
  } else {
    console.log(`${TAG}   ${chalk.dim("Skipping — insufficient identity data")}`);
    return null;
  }

  const payload = {
    only_verified_email: true,  // only spend a credit when email is confirmed deliverable
    data,
  };

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const { data: resp } = await axios.post(
        "https://api.prospeo.io/enrich-person",
        payload,
        {
          headers: { "Content-Type": "application/json", "X-KEY": apiKey },
          timeout: 15_000,
        }
      );

      if (resp?.error) {
        const errCode = resp.error_code;
        // NO_MATCH = person not in DB or no verified email — not an error, just no result
        if (errCode === "NO_MATCH" || errCode === "INVALID_DATAPOINTS") return null;
        if (errCode === "INSUFFICIENT_CREDITS") {
          console.warn(`${TAG} ${chalk.red("Prospeo credits exhausted.")}`);
          return null;
        }
        console.warn(`${TAG}   API error: ${errCode}`);
        return null;
      }

      const emailObj = resp?.person?.email;
      if (!emailObj?.email) return null;

      return {
        email:  emailObj.email,
        status: emailObj.status ?? "found",
      };

    } catch (err) {
      const code    = err.response?.status;
      const errCode = err.response?.data?.error_code;

      if (code === 401 || code === 403) throw new Error("Prospeo auth failed — check PROSPEO_API_KEY");
      if (code === 402 || errCode === "INSUFFICIENT_CREDITS") {
        console.warn(`${TAG} ${chalk.red("Prospeo credits exhausted.")}`);
        return null;
      }
      // NO_MATCH comes as HTTP 400 — not a crash, just no result
      if (errCode === "NO_MATCH" || errCode === "INVALID_DATAPOINTS") return null;

      if (code === 429) {
        if (attempt < retries) { await delay(DELAY_MS * attempt * 3); continue; }
        return null;
      }
      if (attempt < retries) { await delay(DELAY_MS * attempt); continue; }

      console.warn(`${TAG}   HTTP ${code ?? "err"}: ${errCode ?? err.message}`);
      return null;
    }
  }
  return null;
}

async function initStage3(profiles) {
  console.log(`\n${TAG} ${chalk.bold("Resolving work emails via Prospeo /enrich-person …")}`);

  const apiKey = process.env.PROSPEO_API_KEY;
  if (!apiKey) throw new Error("PROSPEO_API_KEY is not set in .env");

  const enriched = [];

  for (let i = 0; i < profiles.length; i++) {
    const profile = profiles[i];
    console.log(`${TAG} [${i + 1}/${profiles.length}] ${chalk.green(profile.name)} (${profile.domain})`);

    // If Stage 2 already found an email (rare but possible), reuse it
    if (profile.email) {
      console.log(`${TAG}   ${chalk.green("✓")} Already have email: ${profile.email}`);
      enriched.push(profile);
      if (i < profiles.length - 1) await delay(DELAY_MS);
      continue;
    }

    const result = await enrichPerson(profile, apiKey);

    if (!result) {
      console.log(`${TAG}   ${chalk.dim("→ No verified email found, contact excluded")}`);
    } else {
      console.log(`${TAG}   ${chalk.green("✓")} ${result.email} [${result.status}]`);
      enriched.push({ ...profile, email: result.email, email_status: result.status });
    }

    if (i < profiles.length - 1) await delay(DELAY_MS);
  }

  console.log(`\n${TAG} ${chalk.green("✓")} ${enriched.length}/${profiles.length} profile(s) have verified emails`);
  return enriched;
}

module.exports = { initStage3 };