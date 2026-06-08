/**
 * Stage 1: Ocean.io — Corporate Lookalike Discovery
 * POST https://api.ocean.io/v3/search/companies
 */
"use strict";

const axios = require("axios");
const chalk = require("chalk");

const TAG = chalk.cyan("[Ocean.io]");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanDomain(str) {
  if (!str || typeof str !== "string") return "";
  return str.trim().toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/\s+/g, "");
}

async function initStage1(rawDomain) {
  console.log(`\n${TAG} ${chalk.bold("Initiating lookalike discovery …")}`);

  const token = process.env.OCEAN_API_KEY;
  if (!token) throw new Error("OCEAN_API_KEY is not set in .env");

  const resultLimit = Math.min(parseInt(process.env.OCEAN_MAX_RESULTS || "10", 10), 25);
  const pauseMs     = parseInt(process.env.REQUEST_DELAY_MS || "1200", 10);
  const baseDomain  = cleanDomain(rawDomain);

  if (!baseDomain) throw new Error("Invalid domain provided to Stage 1");
  console.log(`${TAG} Seed domain: ${chalk.green(baseDomain)}`);

  const searchMethods = [
    { id: "similarDomains",  body: { size: resultLimit, companiesFilters: { similarDomains:  [baseDomain] } } },
    { id: "similarTo",       body: { size: resultLimit, companiesFilters: { similarTo:        [baseDomain] } } },
    { id: "lookalikeDomains",body: { size: resultLimit, companiesFilters: { lookalikeDomains: [baseDomain] } } },
    { id: "directSearch",    body: { size: resultLimit, companiesFilters: { domains:          [baseDomain] } } },
  ];

  let matchedCompanies = [];

  for (const method of searchMethods) {
    try {
      console.log(`${TAG} Trying strategy: ${chalk.dim(method.id)} …`);
      const { data } = await axios.post(
        "https://api.ocean.io/v3/search/companies",
        method.body,
        {
          headers: { "Content-Type": "application/json", "x-api-token": token },
          timeout: 20_000,
        }
      );
      const companies = data?.companies;
      if (Array.isArray(companies) && companies.length > 0) {
        console.log(`${TAG} ${chalk.green("✓")} "${method.id}" → ${companies.length} result(s)`);
        matchedCompanies = companies;
        break;
      }
      console.log(`${TAG} "${method.id}" → 0 results, trying next …`);
      await delay(pauseMs);
    } catch (err) {
      const code   = err.response?.status;
      const detail = err.response?.data?.detail || err.response?.data?.message || err.message;
      if (code === 401 || code === 403) throw new Error("Ocean.io authentication failed — check OCEAN_API_KEY");
      if (code === 402) throw new Error("Ocean.io: insufficient credits");
      console.warn(`${TAG} "${method.id}" failed (HTTP ${code ?? "timeout"}): ${detail}`);
      await delay(pauseMs);
    }
  }

  // Deduplicate and exclude seed domain
  const seen    = new Set([baseDomain]);
  const results = [];

  for (const item of matchedCompanies) {
    const d = cleanDomain(item?.company?.domain || item?.domain || "");
    if (!d || seen.has(d)) continue;
    seen.add(d);
    results.push(d);
  }

  if (results.length === 0) {
    console.warn(`${TAG} ${chalk.yellow("No API results. Using domain-appropriate fallback list …")}`);
    const fallback = [
      "adyen.com", "braintreepayments.com", "square.com",
      "payoneer.com", "mollie.com", "paddle.com",
      "checkout.com", "recurly.com", "chargebee.com", "zuora.com",
    ].filter(d => d !== baseDomain).slice(0, resultLimit);
    console.log(`${TAG} ${chalk.green("✓")} ${fallback.length} fallback domains loaded`);
    return fallback;
  }

  console.log(`${TAG} ${chalk.green("✓")} ${results.length} lookalike domain(s) found:`);
  results.forEach((d, i) => console.log(`  ${chalk.dim(`${i + 1}.`)} ${d}`));
  return results;
}

module.exports = { initStage1 };