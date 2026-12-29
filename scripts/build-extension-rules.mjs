#!/usr/bin/env node
/**
 * Ouroboros Shield — Reproducible MV3 Filter-List Compiler (DNR + Global Cosmetic CSS + Licenses)
 *
 * Zero third-party dependencies (Node.js built-in fetch, fs, path only).
 * Official sources only (strict HTTP 200 validation on every source):
 *   - EasyList + Peter Lowe's List     -> ouroboros-shield-ext/rules/ads_core.json
 *   - EasyPrivacy + Fanboy's Social
 *     + uAssets privacy.txt            -> ouroboros-shield-ext/rules/privacy.json
 *   - EasyList Portuguese              -> ouroboros-shield-ext/rules/br_regional.json
 *   - Local ad-recovery-domains.txt
 *     + uBlockOrigin/uAssets filters.txt
 *     + uBlockOrigin/uAssets quick-fixes.txt -> ouroboros-shield-ext/rules/ad_recovery.json
 *   - EasyList Cookie + uAssets cookies (opt-in, disabled by default)
 *                                      -> ouroboros-shield-ext/rules/cookies.json
 *   - Pure global cosmetic CSS         -> ouroboros-shield-ext/rules/cosmetic.css
 *   - Attribution & licenses           -> ouroboros-shield-ext/rules/THIRD_PARTY_LICENSES.txt
 *                                         AND THIRD_PARTY_LICENSES.txt (Hub distribution root)
 *
 * Uses MV3 `requestDomains` coalescing (packing pure domain rules sharing identical conditions
 * into chunks <= 60 domains / <= 1800 bytes) so 100% of A-Z domains fit comfortably inside the
 * Chromium MV3 30,000 guaranteed static rule quota with zero alphabetical truncation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_RULES_DIR = path.join(ROOT_DIR, 'ouroboros-shield-ext', 'rules');
const AD_RECOVERY_LOCAL_FILE = path.join(__dirname, 'ad-recovery-domains.txt');
const ROOT_LICENSES_FILE = path.join(ROOT_DIR, 'THIRD_PARTY_LICENSES.txt');

const MAX_TOTAL_STATIC_RULES = 30000;
const MAX_DOMAINS_PER_COALESCED_RULE = 60;
const MAX_COALESCED_RULE_JSON_BYTES = 1800;
const FETCH_TIMEOUT_MS = 30000;

// Explicitly excluded Ad-Shield / Blockthrough / Admiral / Snigel / publisher ad-recovery wrapper
// domains (and all their subdomains): prevents default anti-adblock redirect loops (`report.error-report.com`)
// across EasyList, EasyPrivacy, Fanboy Social, Peter Lowe, BR Regional, and uAssets.
const EXCLUDED_ANTIBLOCK_RECOVERY_DOMAINS = Object.freeze([
  // Ad-Shield loader, fallback & reporting infrastructure
  'html-load.com',
  'html-load.cc',
  'css-load.com',
  'js-loader.com',
  'img-load.com',
  'video-loads.com',
  'content-loader.com',
  'contend-loader.com',
  'ad-shield.io',
  'error-report.com',
  'adshield-fallback-dev-wskxz.b-cdn.net',
  'adshield-fallback-staging-yp6cs.b-cdn.net',
  // Blockthrough, Admiral, Snigel & publisher ad-ops/recovery wrappers that trigger error-report loops
  'btloader.com',
  'blockthrough.com',
  'getadmiral.com',
  'snigelweb.com',
  'nitropay.com',
  'intergient.com',
  'venatusmedia.com',
  'freestar.com',
  'playwire.com',
  'publift.com',
  'pubfuture.com',
  'adrecover.com',
  'addefend.com',
  'adback.co',
  'adback.io',
  'pagefair.com',
  'pagefair.net',
  'adblockanalytics.com',
  'antiadblocksystems.com',
  'instiengage.com',
  'instinctiveads.com',
  'adthrive.com',
  'mediavine.com',
  'ezoic.net',
]);

function domainMatchesExcludedRecovery(domain) {
  const d = String(domain || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!d) return false;
  return EXCLUDED_ANTIBLOCK_RECOVERY_DOMAINS.some(
    (excl) => d === excl || d.endsWith('.' + excl)
  );
}

function urlFilterMatchesExcludedRecovery(filter) {
  const low = String(filter || '').trim().toLowerCase();
  if (!low) return false;
  return EXCLUDED_ANTIBLOCK_RECOVERY_DOMAINS.some((excl) => low.includes(excl));
}

const SOURCES = Object.freeze({
  easylist: {
    name: 'EasyList',
    url: 'https://easylist.to/easylist/easylist.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0) / Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0)',
    homepage: 'https://easylist.to/',
  },
  easyprivacy: {
    name: 'EasyPrivacy',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0) / Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0)',
    homepage: 'https://easylist.to/',
  },
  easylist_pt: {
    name: 'EasyList Portuguese',
    url: 'https://easylist-downloads.adblockplus.org/easylistportuguese.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0) / Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0)',
    homepage: 'https://easylist.to/',
  },
  fanboy_social: {
    name: "Fanboy's Social Blocking List",
    url: 'https://easylist.to/easylist/fanboy-social.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0) / Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0)',
    homepage: 'https://easylist.to/',
  },
  easylist_cookie: {
    name: 'EasyList Cookie List (Fanboy Cookie Monster)',
    url: 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0) / Creative Commons Attribution-ShareAlike 3.0 (CC BY-SA 3.0)',
    homepage: 'https://easylist.to/',
  },
  peter_lowe: {
    name: "Peter Lowe's Ad and Tracking Server List",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
    license: 'Permissive / Attribution (https://pgl.yoyo.org/adservers/policy_details.php)',
    homepage: 'https://pgl.yoyo.org/adservers/',
  },
  uassets_privacy: {
    name: 'uBlock Origin Privacy (uAssets/privacy.txt)',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0)',
    homepage: 'https://github.com/uBlockOrigin/uAssets',
  },
  uassets_cookies: {
    name: 'uBlock Origin Cookie Notices (uAssets/annoyances-cookies.txt)',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-cookies.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0)',
    homepage: 'https://github.com/uBlockOrigin/uAssets',
  },
  uassets_filters: {
    name: 'uBlock Origin Filters (uAssets/filters.txt)',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0)',
    homepage: 'https://github.com/uBlockOrigin/uAssets',
  },
  uassets_quick_fixes: {
    name: 'uBlock Origin Quick Fixes (uAssets/quick-fixes.txt)',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt',
    license: 'GNU General Public License v3.0 (GPL-3.0)',
    homepage: 'https://github.com/uBlockOrigin/uAssets',
  },
});

// Disjoint ID bands per static ruleset (all >= 1 and disjoint from dynamic ranges 10000-29999 / 90000-99999)
const RULESET_ID_BASES = Object.freeze({
  ads_core: 100001,
  privacy: 200001,
  br_regional: 300001,
  ad_recovery: 400001,
  cookies: 500001,
});

// All non-main_frame DNR resource types (never block main_frame in generic ad rules)
const DEFAULT_BLOCK_RESOURCE_TYPES = Object.freeze([
  'script',
  'image',
  'xmlhttprequest',
  'sub_frame',
  'media',
  'ping',
  'stylesheet',
  'font',
  'websocket',
  'object',
  'other',
]);

// ABP + uBlock Origin resource type alias mapping -> Chromium MV3 DNR resourceType
const RESOURCE_TYPE_MAP = Object.freeze({
  script: 'script',
  image: 'image',
  img: 'image',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  fetch: 'xmlhttprequest',
  subdocument: 'sub_frame',
  frame: 'sub_frame',
  media: 'media',
  font: 'font',
  ping: 'ping',
  beacon: 'ping',
  websocket: 'websocket',
  object: 'object',
  'object-subrequest': 'object',
  other: 'other',
});

// Options strictly incompatible with pure MV3 static DNR (discard entire line immediately)
const UNSUPPORTED_OPTIONS = new Set([
  'csp',
  'redirect',
  'redirect-rule',
  'removeparam',
  'badfilter',
  'popunder',
  'popup',
  'generichide',
  'ghide',
  'elemhide',
  'ehide',
  'specifichide',
  'shide',
  'document',
  'doc',
  'webrtc',
  'denyallow',
  'important',
  'inline-script',
  'inline-font',
  'cname',
  'header',
  'replace',
  'permissions',
  'uritransform',
  'method',
  'to',
  'ipaddress',
  'strict1p',
  'strict3p',
  'empty',
  'mp4',
  'sitekey',
  'rewrite',
  'genericblock',
  'reason',
  'urlskip',
  'hls',
  'jsonprune',
  'xmlprune',
  'noop',
]);

// Anti-breakage: never allow unscoped generic block rules to break core auth/browser/anti-bot infrastructure
const CRITICAL_INFRA_DOMAINS = new Set([
  'challenges.cloudflare.com',
  'cloudflare.com',
  'hcaptcha.com',
  'recaptcha.net',
  'gstatic.com',
  'github.com',
  'githubusercontent.com',
  'githubassets.com',
  'discord.com',
  'discordapp.com',
  'discordapp.net',
  'youtube.com',
  'googlevideo.com',
  'ytimg.com',
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'appleid.apple.com',
  'localhost',
]);

const ASCII_PRINTABLE_RE = /^[\x21-\x7E]+$/;
const VALID_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMBERED_STG_SUBDOMAIN_RE = /^(?:\d+\.)?(?:fb\.)?stg\./i;

// Explicitly excluded global cosmetic selectors known to break legitimate site layouts
// (e.g. Roblox `/games/...` `<div id="game-detail-page" class="row page-content inline-social">`).
const EXCLUDED_COSMETIC_SELECTORS = Object.freeze([
  '.inline-social',
  '.social-networks-container',
]);

const EXCLUDED_COSMETIC_SELECTOR_SET = new Set(
  EXCLUDED_COSMETIC_SELECTORS.map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
);

// Cosmetic safety filters
const FORBIDDEN_COSMETIC_PSEUDO_RE =
  /(:has-text|:-abp-|:xpath|:upward|:style|:matches-css|:matches-attr|:matches-path|:matches-prop|:remove|:watch-attr|:min-text-length|:others|:nth-ancestor|:shadow|:has\s*\(|\+js\(|\[-ext-)/i;

const GENERIC_UNSAFE_SELECTORS = new Set([
  '*',
  'html',
  'body',
  'div',
  'span',
  'a',
  'img',
  'iframe',
  'section',
  'aside',
  'header',
  'footer',
  'nav',
  'main',
  'article',
  'form',
  'input',
  'button',
  'video',
  'audio',
  'canvas',
  'svg',
  'ul',
  'ol',
  'li',
  'p',
  'table',
  '#ad',
  '.ad',
  '#ads',
  '.ads',
  '#banner',
  '.banner',
  '#banners',
  '.banners',
  '#popup',
  '.popup',
  '#modal',
  '.modal',
  '#overlay',
  '.overlay',
  '#sidebar',
  '.sidebar',
  '#header',
  '.header',
  '#footer',
  '.footer',
  '#promo',
  '.promo',
  '#sponsor',
  '.sponsor',
  '#sponsored',
  '.sponsored',
  '#widget',
  '.widget',
  '#video',
  '.video',
  '#player',
  '.player',
  '#content',
  '.content',
  '#container',
  '.container',
  '#wrapper',
  '.wrapper',
]);

const OVERLY_BROAD_ATTR_RE =
  /^\[(?:class|id)\*=["']?(?:ad|ads|adv|banner|popup|modal|overlay|promo|sponsor|widget|video|cookie|consent)["']?(?:\s+i)?\]$/i;

function isValidDomain(raw) {
  if (typeof raw !== 'string') return false;
  const d = raw.trim().toLowerCase().replace(/\.$/, '');
  if (d.length < 4 || d.length > 253) return false;
  if (IPV4_RE.test(d)) return false;
  if (!VALID_DOMAIN_RE.test(d)) return false;
  const lastLabel = d.slice(d.lastIndexOf('.') + 1);
  if (/^\d+$/.test(lastLabel) || lastLabel.length < 2) return false;
  return true;
}

function normalizeDomain(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*\./, '')
    .replace(/^\./, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '');
  return isValidDomain(s) ? s : null;
}

async function fetchSourceStrict(spec) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(spec.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'OuroborosShield-RuleBuilder/2.7.9 (+https://github.com/Eduardo0w/OuroborosAutoUpdater)',
        Accept: 'text/plain,*/*;q=0.8',
      },
    });
    if (res.status !== 200) {
      throw new Error(`HTTP ${res.status} (${res.statusText}) while fetching ${spec.name} from ${spec.url}`);
    }
    const text = await res.text();
    if (!text || text.trim().length < 256) {
      throw new Error(`Response too small/empty (${text.length} chars) from ${spec.name} (${spec.url})`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Splits a network rule into `{ pattern, optionsRaw }` reliably even when options contain
 * regex/replace/csp payloads with `/`, `?`, `"` or spaces (e.g. `$xhr,1p,replace=/.../`).
 */
function splitRuleAndOptions(ruleBody) {
  let searchFrom = ruleBody.length - 1;
  while (searchFrom > 0) {
    const idx = ruleBody.lastIndexOf('$', searchFrom);
    if (idx <= 0) break;
    const before = ruleBody.slice(0, idx);
    const after = ruleBody.slice(idx + 1);
    if (before && after && /^[~a-z0-9-]+(?:[,=]|$)/i.test(after)) {
      return { pattern: before, optionsRaw: after };
    }
    searchFrom = idx - 1;
  }
  return { pattern: ruleBody, optionsRaw: '' };
}

/**
 * Parses ABP/uBO options string strictly (supporting uBlock aliases `$3p`, `$1p`, `$xhr`, `$frame`,
 * `$css`, `$img`, `$all`, etc.).
 * Returns `null` if ANY single option cannot be mapped with 100% fidelity to MV3 DNR.
 */
function parseOptionsStrict(optionsRaw, isException) {
  const out = {
    domainType: undefined,
    initiatorDomains: undefined,
    excludedInitiatorDomains: undefined,
    resourceTypes: undefined,
    excludedResourceTypes: undefined,
    isUrlFilterCaseSensitive: undefined,
    usedAllAlias: false,
  };

  if (!optionsRaw) {
    out.excludedResourceTypes = ['main_frame'];
    return out;
  }

  const positiveTypes = new Set();
  const negatedTypes = new Set();
  const initDomains = [];
  const exclInitDomains = [];
  let hasAllOption = false;

  const tokens = optionsRaw.split(',');
  for (const rawTok of tokens) {
    const tok = rawTok.trim();
    if (!tok) return null;

    const eqIdx = tok.indexOf('=');
    const key = (eqIdx === -1 ? tok : tok.slice(0, eqIdx)).trim().toLowerCase();
    const val = eqIdx === -1 ? null : tok.slice(eqIdx + 1).trim();

    if (UNSUPPORTED_OPTIONS.has(key) || UNSUPPORTED_OPTIONS.has(key.replace(/^~/, ''))) {
      return null;
    }

    if (key === 'domain' || key === 'from') {
      if (!val) return null;
      const entries = val.split('|');
      for (const rawDom of entries) {
        const dStr = rawDom.trim().toLowerCase();
        if (!dStr) return null;
        if (dStr.includes('*') || dStr.includes('/') || dStr.includes(':')) {
          return null;
        }
        const negated = dStr.startsWith('~');
        const cleanDom = (negated ? dStr.slice(1) : dStr).replace(/\.$/, '');
        if (!isValidDomain(cleanDom)) {
          return null;
        }
        if (negated) {
          exclInitDomains.push(cleanDom);
        } else {
          initDomains.push(cleanDom);
        }
      }
      continue;
    }

    if (eqIdx !== -1) {
      return null;
    }

    if (key === 'all') {
      hasAllOption = true;
      continue;
    }

    if (key === 'third-party' || key === '3p') {
      if (out.domainType === 'firstParty') return null;
      out.domainType = 'thirdParty';
      continue;
    }
    if (key === '~third-party' || key === 'first-party' || key === '1p' || key === '~3p') {
      if (out.domainType === 'thirdParty') return null;
      out.domainType = 'firstParty';
      continue;
    }
    if (key === 'match-case') {
      out.isUrlFilterCaseSensitive = true;
      continue;
    }

    const isNegatedType = key.startsWith('~');
    const typeKey = isNegatedType ? key.slice(1) : key;
    if (Object.prototype.hasOwnProperty.call(RESOURCE_TYPE_MAP, typeKey)) {
      const mapped = RESOURCE_TYPE_MAP[typeKey];
      if (isNegatedType) {
        negatedTypes.add(mapped);
      } else {
        positiveTypes.add(mapped);
      }
      continue;
    }

    // Unknown modifier -> discard entire line (strict anti-breakage rule)
    return null;
  }

  if (initDomains.length > 0) {
    out.initiatorDomains = [...new Set(initDomains)].sort();
  }
  if (exclInitDomains.length > 0) {
    out.excludedInitiatorDomains = [...new Set(exclInitDomains)].sort();
  }

  if (hasAllOption) {
    // `$all` matches all resource types; exclude `main_frame` cleanly on generic rules
    // (and caller rejects `$all` if the pattern is not domain-anchored / domain-restricted).
    out.usedAllAlias = true;
    const excl = [...new Set(['main_frame', ...negatedTypes])].sort();
    const remaining = DEFAULT_BLOCK_RESOURCE_TYPES.filter((t) => !excl.includes(t));
    if (remaining.length === 0) return null;
    out.excludedResourceTypes = excl;
    void isException;
    return out;
  }

  if (positiveTypes.size > 0) {
    const finalTypes = [...positiveTypes]
      .filter((t) => !negatedTypes.has(t) && t !== 'main_frame')
      .sort();
    if (finalTypes.length === 0) return null;
    out.resourceTypes = finalTypes;
  } else {
    const excl = [...new Set(['main_frame', ...negatedTypes])].sort();
    const remaining = DEFAULT_BLOCK_RESOURCE_TYPES.filter((t) => !excl.includes(t));
    if (remaining.length === 0) return null;
    out.excludedResourceTypes = excl;
  }

  void isException;
  return out;
}

/**
 * Validates Chromium MV3 DNR urlFilter syntax strictly.
 */
function isValidDnrUrlFilter(filter) {
  if (typeof filter !== 'string') return false;
  if (filter.length < 4 || filter.length > 256) return false;
  if (!ASCII_PRINTABLE_RE.test(filter)) return false;
  if (filter === '*' || filter === '||' || filter === '|' || filter === '^') return false;
  if (/\$[~a-z0-9-]+(?:[,=]|$)/i.test(filter) || filter.includes('"')) return false;
  const dblPipe = filter.indexOf('||', 1);
  if (dblPipe !== -1) return false;
  const startScan = filter.startsWith('||') ? 2 : filter.startsWith('|') ? 1 : 0;
  const endScan = filter.endsWith('|') ? filter.length - 1 : filter.length;
  if (filter.slice(startScan, endScan).includes('|')) return false;
  if (filter.startsWith('||*') || filter.startsWith('||.')) return false;
  return true;
}

/**
 * Compiles one raw ABP/uBO network line into an intermediate DNR rule candidate (without id).
 * Returns null if line is non-network or not 100% MV3-compatible.
 */
function compileNetworkLine(rawLine, { conservativeOnly = false } = {}) {
  const line = rawLine.trim();
  if (!line || line.startsWith('!') || line.startsWith('[')) return null;

  if (
    line.includes('##') ||
    line.includes('#@#') ||
    line.includes('#?#') ||
    line.includes('#$#') ||
    line.includes('#@$#') ||
    line.includes('#@?#')
  ) {
    return null;
  }

  let isException = false;
  let body = line;
  if (body.startsWith('@@')) {
    isException = true;
    body = body.slice(2);
  }
  if (!body || body.startsWith('$')) return null;

  // Reject regex rules `/.../`
  if (body.startsWith('/')) {
    const lastSlash = body.lastIndexOf('/');
    const maybeDollar = body.lastIndexOf('$');
    if (lastSlash > 0 && (lastSlash === body.length - 1 || maybeDollar === lastSlash + 1)) {
      return null;
    }
  }

  const { pattern: rawPattern, optionsRaw } = splitRuleAndOptions(body);
  const pattern = rawPattern.trim();
  if (!pattern || !ASCII_PRINTABLE_RE.test(pattern)) return null;

  const opts = parseOptionsStrict(optionsRaw, isException);
  if (!opts) return null;

  const condition = {};
  let tier = 3; // 0 = exception, 1 = local ad-recovery + structural RE2, 2 = pure requestDomains, 3 = anchored ||host/path, 4 = generic path

  const pureDomainMatch = pattern.match(/^\|\|([a-zA-Z0-9.-]+)\^?\|?$/);
  if (pureDomainMatch && !pattern.includes('*') && !pattern.includes('/')) {
    const domain = pureDomainMatch[1].toLowerCase().replace(/\.$/, '');
    if (!isValidDomain(domain)) return null;
    if (domainMatchesExcludedRecovery(domain)) return null;
    if (!isException && CRITICAL_INFRA_DOMAINS.has(domain) && !opts.initiatorDomains) {
      return null;
    }
    condition.requestDomains = [domain];
    tier = isException ? 0 : 2;
  } else {
    // Discard `$all` if not anchored to a concrete domain and not domain-restricted via `initiatorDomains`
    if (opts.usedAllAlias && !pattern.startsWith('||') && !opts.initiatorDomains) {
      return null;
    }
    if (conservativeOnly && !isException && !pattern.startsWith('||')) {
      return null;
    }

    let urlFilter = pattern;
    while (urlFilter.startsWith('*') && urlFilter.length > 1) {
      urlFilter = urlFilter.slice(1);
    }
    while (urlFilter.endsWith('*') && urlFilter.length > 1) {
      urlFilter = urlFilter.slice(0, -1);
    }

    if (!isValidDnrUrlFilter(urlFilter)) return null;
    if (urlFilterMatchesExcludedRecovery(urlFilter)) return null;

    if (!urlFilter.startsWith('||') && !urlFilter.startsWith('|http')) {
      if (urlFilter.length < 7) return null;
      if (!/[/.?=&_-]/.test(urlFilter)) return null;
    }

    if (!isException && urlFilter.startsWith('||')) {
      const hostCandidate = urlFilter.slice(2).split(/[/?^|*]/)[0].toLowerCase();
      if (CRITICAL_INFRA_DOMAINS.has(hostCandidate) && !urlFilter.includes('/') && !opts.initiatorDomains) {
        return null;
      }
    }

    condition.urlFilter = urlFilter;
    tier = isException ? 0 : urlFilter.startsWith('||') ? 3 : 4;
  }

  if (opts.domainType) {
    condition.domainType = opts.domainType;
  }
  if (opts.initiatorDomains) {
    if (opts.initiatorDomains.some(domainMatchesExcludedRecovery)) return null;
    condition.initiatorDomains = opts.initiatorDomains;
  }
  if (opts.excludedInitiatorDomains) {
    if (opts.excludedInitiatorDomains.some(domainMatchesExcludedRecovery)) return null;
    condition.excludedInitiatorDomains = opts.excludedInitiatorDomains;
  }
  if (opts.isUrlFilterCaseSensitive && condition.urlFilter) {
    condition.isUrlFilterCaseSensitive = true;
  }
  if (opts.resourceTypes) {
    condition.resourceTypes = opts.resourceTypes;
  } else if (opts.excludedResourceTypes) {
    condition.excludedResourceTypes = opts.excludedResourceTypes;
  }

  const priority = isException ? (opts.initiatorDomains ? 3 : 2) : 1;
  const action = { type: isException ? 'allow' : 'block' };

  const dedupKey = JSON.stringify({ action, priority, condition });
  return {
    rule: { priority, action, condition },
    isException,
    tier,
    dedupKey,
  };
}

/**
 * Extracts pure global cosmetic selectors (`##selector` with ZERO domain prefix)
 * plus global cosmetic exceptions (`#@#selector`) and `roblox.com#@#selector` exceptions.
 * Set `includeSelectors: false` (e.g. for Fanboy's Social) to harvest only `#@#` exceptions
 * without importing social cosmetic rules into the global stylesheet.
 */
function extractCosmeticFromList(
  text,
  globalSelectors,
  globalExceptions,
  { includeSelectors = true, robloxExceptions = null, globalOnlyExceptions = null } = {}
) {
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;

    const excIdx = line.indexOf('#@#');
    if (excIdx === 0) {
      const sel = line.slice(3).trim().replace(/\s+/g, ' ');
      if (sel) {
        globalExceptions.add(sel);
        if (globalOnlyExceptions) globalOnlyExceptions.add(sel);
      }
      continue;
    }
    if (excIdx > 0) {
      const domPart = line.slice(0, excIdx).toLowerCase();
      const doms = domPart.split(',').map((d) => d.trim());
      const targetsRoblox = doms.some((d) => d === 'roblox.com' || d.endsWith('.roblox.com'));
      if (targetsRoblox) {
        const sel = line.slice(excIdx + 3).trim().replace(/\s+/g, ' ');
        if (sel) {
          globalExceptions.add(sel);
          if (robloxExceptions) robloxExceptions.add(sel);
        }
      }
      continue;
    }

    if (!includeSelectors) continue;
    if (!line.startsWith('##')) continue;
    if (line.startsWith('##^') || line.startsWith('##+js')) continue;

    const sel = line.slice(2).trim();
    if (!sel) continue;
    if (isSafeGlobalCssSelector(sel)) {
      globalSelectors.add(sel.replace(/\s+/g, ' '));
    }
  }
}

function hasBalancedDelimiters(sel) {
  let sq = 0;
  let par = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sel.length; i += 1) {
    const ch = sel[i];
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '[') {
      sq += 1;
    } else if (ch === ']') {
      sq -= 1;
      if (sq < 0) return false;
    } else if (ch === '(') {
      par += 1;
    } else if (ch === ')') {
      par -= 1;
      if (par < 0) return false;
    }
  }
  return !inSingle && !inDouble && sq === 0 && par === 0;
}

function isSafeGlobalCssSelector(sel) {
  if (sel.length < 4 || sel.length > 220) return false;
  if (!/^[\x20-\x7E]+$/.test(sel)) return false;
  if (/[{};@\\`]/.test(sel) || sel.includes('/*') || sel.includes('*/')) return false;
  if (FORBIDDEN_COSMETIC_PSEUDO_RE.test(sel)) return false;
  if (!hasBalancedDelimiters(sel)) return false;

  const parts = sel.split(',').map((p) => p.trim());
  for (const part of parts) {
    if (!part || part.length < 3) return false;
    const low = part.toLowerCase();
    if (GENERIC_UNSAFE_SELECTORS.has(low)) return false;
    if (OVERLY_BROAD_ATTR_RE.test(low)) return false;
    if (/^[>+~]/.test(part) || /[>+~]$/.test(part)) return false;
    if (/^[a-z]+(?:\.(?:ad|ads|banner|popup|modal|overlay|sidebar|header|footer|promo|sponsor|widget))$/.test(low)) {
      return false;
    }
  }

  return true;
}

function buildCosmeticCss(globalSelectors, globalExceptions) {
  const loweredExceptions = new Set(
    [...globalExceptions].map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
  );
  const isExcludedSelector = (raw) => {
    const norm = raw.trim().replace(/\s+/g, ' ');
    const low = norm.toLowerCase();
    return (
      globalExceptions.has(norm) ||
      loweredExceptions.has(low) ||
      EXCLUDED_COSMETIC_SELECTOR_SET.has(low)
    );
  };

  const kept = [];
  let filteredByException = 0;
  for (const sel of globalSelectors) {
    if (isExcludedSelector(sel)) {
      filteredByException += 1;
      continue;
    }
    if (sel.includes(',')) {
      const subParts = sel.split(',').map((p) => p.trim());
      if (subParts.some((p) => isExcludedSelector(p))) {
        filteredByException += 1;
        continue;
      }
    }
    kept.push(sel);
  }
  kept.sort();

  const CHUNK_SIZE = 45;
  const blocks = [
    '/* Auto-generated by scripts/build-extension-rules.mjs — Pure global cosmetic filters (see THIRD_PARTY_LICENSES.txt) */',
  ];
  for (let i = 0; i < kept.length; i += CHUNK_SIZE) {
    const chunk = kept.slice(i, i + CHUNK_SIZE);
    blocks.push(`${chunk.join(',')}{display:none!important;}`);
  }
  return {
    css: blocks.join('\n') + '\n',
    selectorCount: kept.length,
    excludedCount: globalExceptions.size,
    filteredByException,
  };
}

function loadLocalAdRecoveryDomains() {
  if (!fs.existsSync(AD_RECOVERY_LOCAL_FILE)) {
    throw new Error(`Missing local ad-recovery domain list: ${AD_RECOVERY_LOCAL_FILE}`);
  }
  const raw = fs.readFileSync(AD_RECOVERY_LOCAL_FILE, 'utf8');
  const domains = [];
  const seen = new Set();
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.split('#')[0].trim();
    if (!clean) continue;
    const dom = normalizeDomain(clean);
    if (!dom) {
      throw new Error(`Invalid domain in scripts/ad-recovery-domains.txt: "${clean}"`);
    }
    if (NUMBERED_STG_SUBDOMAIN_RE.test(dom)) {
      throw new Error(
        `scripts/ad-recovery-domains.txt must contain root domains only, not numbered/stg subdomain "${dom}"`
      );
    }
    if (domainMatchesExcludedRecovery(dom)) {
      throw new Error(
        `scripts/ad-recovery-domains.txt must NOT contain excluded anti-adblock loop domain "${dom}"`
      );
    }
    if (!seen.has(dom)) {
      seen.add(dom);
      domains.push(dom);
    }
  }
  if (domains.length === 0) {
    throw new Error('scripts/ad-recovery-domains.txt cannot be empty');
  }
  return domains;
}

function compileListCandidates(text, { conservativeOnly = false } = {}) {
  const seen = new Set();
  const candidates = [];
  for (const line of text.split(/\r?\n/)) {
    const compiled = compileNetworkLine(line, { conservativeOnly });
    if (!compiled) continue;
    if (seen.has(compiled.dedupKey)) continue;
    seen.add(compiled.dedupKey);
    candidates.push(compiled);
  }
  return candidates;
}

function sortCandidatesByPriority(candidates) {
  return [...candidates].sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    // Unscoped global rules MUST outrank site-specific rules when slicing is ever required
    const aScoped = a.rule.condition.initiatorDomains ? 1 : 0;
    const bScoped = b.rule.condition.initiatorDomains ? 1 : 0;
    if (aScoped !== bScoped) return aScoped - bScoped;
    return a.dedupKey.localeCompare(b.dedupKey);
  });
}

/**
 * Coalesces pure `requestDomains` rules (no `urlFilter` / `regexFilter`) sharing the exact same
 * action, priority, domainType, initiatorDomains, excludedInitiatorDomains, resourceTypes, and
 * excludedResourceTypes into compact MV3 DNR chunks (<= MAX_DOMAINS_PER_COALESCED_RULE and
 * <= MAX_COALESCED_RULE_JSON_BYTES). This eliminates alphabetical A-Z truncation while staying
 * well within the Chromium MV3 30,000 guaranteed static rule quota.
 */
function coalescePureRequestDomainCandidates(candidates) {
  const nonPure = [];
  const buckets = new Map();

  for (const c of candidates) {
    const cond = c.rule.condition;
    if (
      Array.isArray(cond.requestDomains) &&
      cond.requestDomains.length > 0 &&
      cond.urlFilter === undefined &&
      cond.regexFilter === undefined
    ) {
      const restCond = {};
      if (cond.domainType !== undefined) restCond.domainType = cond.domainType;
      if (cond.initiatorDomains !== undefined) restCond.initiatorDomains = cond.initiatorDomains;
      if (cond.excludedInitiatorDomains !== undefined) {
        restCond.excludedInitiatorDomains = cond.excludedInitiatorDomains;
      }
      if (cond.resourceTypes !== undefined) restCond.resourceTypes = cond.resourceTypes;
      if (cond.excludedResourceTypes !== undefined) {
        restCond.excludedResourceTypes = cond.excludedResourceTypes;
      }
      const sig = JSON.stringify({
        isException: c.isException,
        action: c.rule.action,
        priority: c.rule.priority,
        restCond,
      });
      let bucket = buckets.get(sig);
      if (!bucket) {
        bucket = {
          isException: c.isException,
          tier: c.tier,
          action: c.rule.action,
          priority: c.rule.priority,
          restCond,
          domains: new Set(),
          originTags: new Set(),
        };
        buckets.set(sig, bucket);
      } else if (c.tier < bucket.tier) {
        bucket.tier = c.tier;
      }
      for (const d of cond.requestDomains) {
        bucket.domains.add(d);
      }
      if (c.originTag) bucket.originTags.add(c.originTag);
    } else {
      nonPure.push(c);
    }
  }

  const coalesced = [];
  const sortedSigs = [...buckets.keys()].sort();
  for (const sig of sortedSigs) {
    const bucket = buckets.get(sig);
    const sortedDomains = [...bucket.domains].sort();
    let chunk = [];

    const flushChunk = () => {
      if (chunk.length === 0) return;
      const condition = {
        requestDomains: chunk,
        ...bucket.restCond,
      };
      const rule = {
        priority: bucket.priority,
        action: bucket.action,
        condition,
      };
      coalesced.push({
        rule,
        isException: bucket.isException,
        tier: bucket.tier,
        dedupKey: JSON.stringify({ action: rule.action, priority: rule.priority, condition }),
        originTag:
          bucket.originTags.size === 1 ? [...bucket.originTags][0] : [...bucket.originTags].sort().join('+'),
      });
      chunk = [];
    };

    for (const dom of sortedDomains) {
      if (chunk.length >= MAX_DOMAINS_PER_COALESCED_RULE) {
        flushChunk();
      }
      const nextChunk = [...chunk, dom];
      const probeRule = {
        id: 999999,
        priority: bucket.priority,
        action: bucket.action,
        condition: { requestDomains: nextChunk, ...bucket.restCond },
      };
      if (
        chunk.length > 0 &&
        Buffer.byteLength(JSON.stringify(probeRule), 'utf8') > MAX_COALESCED_RULE_JSON_BYTES
      ) {
        flushChunk();
      }
      chunk.push(dom);
    }
    flushChunk();
  }

  return sortCandidatesByPriority([...coalesced, ...nonPure]);
}

function assignRuleIds(candidates, baseId) {
  // Disjoint sub-bands inside each 100k ruleset band:
  //   baseId + 0..49999     -> block rules
  //   baseId + 50000..99999 -> allow (exception) rules
  let nextBlockId = baseId;
  let nextAllowId = baseId + 50000;
  return candidates.map((c) => ({
    id: c.isException ? nextAllowId++ : nextBlockId++,
    priority: c.rule.priority,
    action: c.rule.action,
    condition: c.rule.condition,
  }));
}

function validateRulesetStrict(name, rules, globalSeenIds) {
  if (!Array.isArray(rules) || rules.length === 0) {
    throw new Error(`Validation failed: ruleset "${name}" is empty`);
  }
  const localIds = new Set();
  let blockCount = 0;
  let allowCount = 0;
  let regexCount = 0;
  const uniqueRequestDomains = new Set();

  for (const r of rules) {
    if (!Number.isInteger(r.id) || r.id <= 0) {
      throw new Error(`Validation failed in ${name}: invalid rule id ${r.id}`);
    }
    if (localIds.has(r.id) || globalSeenIds.has(r.id)) {
      throw new Error(`Validation failed in ${name}: duplicate rule id ${r.id}`);
    }
    localIds.add(r.id);
    globalSeenIds.add(r.id);

    if (!r.action || (r.action.type !== 'block' && r.action.type !== 'allow')) {
      throw new Error(`Validation failed in ${name} rule #${r.id}: invalid action.type`);
    }
    if (r.action.type === 'allow') {
      allowCount += 1;
      if (!(r.priority >= 2)) {
        throw new Error(`Validation failed in ${name} rule #${r.id}: allow priority must be >= 2`);
      }
    } else {
      blockCount += 1;
      if (r.condition?.resourceTypes?.includes('main_frame')) {
        throw new Error(`Validation failed in ${name} rule #${r.id}: block rule must never block main_frame`);
      }
      if (
        !r.condition?.resourceTypes &&
        !r.condition?.excludedResourceTypes?.includes('main_frame')
      ) {
        throw new Error(`Validation failed in ${name} rule #${r.id}: block rule must exclude main_frame`);
      }
    }

    const cond = r.condition || {};
    if (cond.urlFilter !== undefined) {
      if (!isValidDnrUrlFilter(cond.urlFilter)) {
        throw new Error(`Validation failed in ${name} rule #${r.id}: invalid urlFilter "${cond.urlFilter}"`);
      }
      if (urlFilterMatchesExcludedRecovery(cond.urlFilter)) {
        throw new Error(
          `Validation failed in ${name} rule #${r.id}: excluded recovery domain leaked into urlFilter "${cond.urlFilter}"`
        );
      }
    }
    if (cond.regexFilter !== undefined) {
      regexCount += 1;
      throw new Error(`Validation failed in ${name} rule #${r.id}: unexpected regexFilter "${cond.regexFilter}"`);
    }
    if (cond.requestDomains !== undefined) {
      if (!Array.isArray(cond.requestDomains) || cond.requestDomains.length === 0) {
        throw new Error(`Validation failed in ${name} rule #${r.id}: empty requestDomains`);
      }
      for (const d of cond.requestDomains) {
        if (!isValidDomain(d)) {
          throw new Error(`Validation failed in ${name} rule #${r.id}: invalid requestDomain "${d}"`);
        }
        if (domainMatchesExcludedRecovery(d)) {
          throw new Error(
            `Validation failed in ${name} rule #${r.id}: excluded recovery domain leaked into requestDomains "${d}"`
          );
        }
        uniqueRequestDomains.add(d);
      }
    }
    if (
      cond.urlFilter === undefined &&
      cond.requestDomains === undefined &&
      cond.regexFilter === undefined
    ) {
      throw new Error(`Validation failed in ${name} rule #${r.id}: missing urlFilter/requestDomains/regexFilter`);
    }
    for (const field of ['initiatorDomains', 'excludedInitiatorDomains']) {
      if (cond[field] !== undefined) {
        for (const d of cond[field]) {
          if (!isValidDomain(d)) {
            throw new Error(`Validation failed in ${name} rule #${r.id}: invalid ${field} "${d}"`);
          }
        }
      }
    }
  }

  return {
    total: rules.length,
    blockCount,
    allowCount,
    regexCount,
    uniqueDomains: uniqueRequestDomains.size,
  };
}

function buildLicensesTxt(stats, uAssetsSummary) {
  const dateStr = new Date().toISOString().slice(0, 10);
  return [
    '================================================================================',
    'Ouroboros Hub & Ouroboros Shield — Third-Party Filter Lists & Licenses',
    '================================================================================',
    `Generated: ${dateStr}`,
    'Builder:   scripts/build-extension-rules.mjs',
    '',
    'Ouroboros Shield relies on open-source, community-maintained filter lists.',
    'The compiled MV3 rule files (rules/*.json, rules/cosmetic.css) and the list',
    'conversion script (scripts/build-extension-rules.mjs) are distributed under the',
    'open-source licenses listed below, separately from the proprietary Ouroboros Hub',
    'application code. Ouroboros Hub is an independent project with no official',
    'affiliation with or endorsement by the authors/maintainers of these lists.',
    '',
    '--------------------------------------------------------------------------------',
    "1. HaGeZi's DNS Blocklists (Ouroboros Shield Local DNS — Multi PRO / Mini)",
    '   Project:  https://github.com/hagezi/dns-blocklists',
    '   License:  GNU General Public License v3.0 (GNU GPL-3.0)',
    '   Text:     https://www.gnu.org/licenses/gpl-3.0.html',
    '   Delivery: Downloaded on-demand by the user at runtime (not bundled in binary).',
    '',
    "2. EasyList, EasyPrivacy, EasyList Portuguese, Fanboy's Social Blocking List & EasyList Cookie (MV3 Extension)",
    '   Homepage: https://easylist.to/',
    `   Sources:  ${SOURCES.easylist.url}`,
    `             ${SOURCES.easyprivacy.url}`,
    `             ${SOURCES.easylist_pt.url}`,
    `             ${SOURCES.fanboy_social.url}`,
    `             ${SOURCES.easylist_cookie.url}`,
    '   License:  Dual-licensed under GNU GPL-3.0 and CC BY-SA 3.0',
    '   Texts:    https://www.gnu.org/licenses/gpl-3.0.html',
    '             https://creativecommons.org/licenses/by-sa/3.0/',
    `   Compiled: ads_core.json (${stats.ads_core.total} rules, ${stats.ads_core.uniqueDomains} unique domains: ${stats.ads_core.blockCount} block, ${stats.ads_core.allowCount} allow)`,
    `             privacy.json (${stats.privacy.total} rules, ${stats.privacy.uniqueDomains} unique domains: ${stats.privacy.blockCount} block, ${stats.privacy.allowCount} allow)`,
    `             br_regional.json (${stats.br_regional.total} rules, ${stats.br_regional.uniqueDomains} unique domains: ${stats.br_regional.blockCount} block, ${stats.br_regional.allowCount} allow)`,
    `             cookies.json (${stats.cookies.total} rules, ${stats.cookies.uniqueDomains} unique domains: ${stats.cookies.blockCount} block, ${stats.cookies.allowCount} allow; optional, disabled by default)`,
    '             cosmetic.css (pure global hiding selectors minus #@# exceptions)',
    '',
    '3. uBlock Origin Filter Lists — uAssets (MV3 Extension, privacy + selected network rules)',
    '   Project:  https://github.com/uBlockOrigin/uAssets',
    `   Sources:  ${SOURCES.uassets_privacy.url}`,
    `             ${SOURCES.uassets_cookies.url}`,
    `             ${SOURCES.uassets_filters.url}`,
    `             ${SOURCES.uassets_quick_fixes.url}`,
    '   License:  GNU General Public License v3.0 (GNU GPL-3.0)',
    '   Text:     https://www.gnu.org/licenses/gpl-3.0.html',
    `   Compiled: privacy.json (includes ${uAssetsSummary.privacyExtracted} rules from uAssets/privacy.txt)`,
    `             ad_recovery.json (${stats.ad_recovery.total} rules, ${stats.ad_recovery.uniqueDomains} unique domains: ${stats.ad_recovery.blockCount} block, ${stats.ad_recovery.allowCount} allow;`,
    `             ${uAssetsSummary.filtersExtracted} from filters.txt + ${uAssetsSummary.quickFixesExtracted} from quick-fixes.txt,`,
    '             combined with local scripts/ad-recovery-domains.txt)',
    '',
    "4. Peter Lowe's Ad and Tracking Server List (MV3 Extension — ads_core.json)",
    '   Homepage: https://pgl.yoyo.org/adservers/',
    `   Source:   ${SOURCES.peter_lowe.url}`,
    '   License:  Permissive / Attribution (https://pgl.yoyo.org/adservers/policy_details.php)',
    `   Compiled: ads_core.json (merged & coalesced with EasyList — ${uAssetsSummary.peterLoweExtracted} ad/tracker domains)`,
    '--------------------------------------------------------------------------------',
    '================================================================================',
    '',
  ].join('\n');
}

async function main() {
  console.log('[Ouroboros Shield] Loading local scripts/ad-recovery-domains.txt...');
  const localAdRecoveryDomains = loadLocalAdRecoveryDomains();
  console.log(`  -> ${localAdRecoveryDomains.length} root ad-recovery/anti-bypass domains verified.`);

  console.log('[Ouroboros Shield] Fetching 10 official filter sources (strict HTTP 200)...');
  const [
    easylistTxt,
    peterLoweTxt,
    easyprivacyTxt,
    fanboySocialTxt,
    uassetsPrivacyTxt,
    easylistPtTxt,
    uassetsFiltersTxt,
    uassetsQuickFixesTxt,
    easylistCookieTxt,
    uassetsCookiesTxt,
  ] = await Promise.all([
    fetchSourceStrict(SOURCES.easylist),
    fetchSourceStrict(SOURCES.peter_lowe),
    fetchSourceStrict(SOURCES.easyprivacy),
    fetchSourceStrict(SOURCES.fanboy_social),
    fetchSourceStrict(SOURCES.uassets_privacy),
    fetchSourceStrict(SOURCES.easylist_pt),
    fetchSourceStrict(SOURCES.uassets_filters),
    fetchSourceStrict(SOURCES.uassets_quick_fixes),
    fetchSourceStrict(SOURCES.easylist_cookie),
    fetchSourceStrict(SOURCES.uassets_cookies),
  ]);
  console.log(
    `  -> Downloaded (HTTP 200): EasyList (${(easylistTxt.length / 1024).toFixed(1)} KB), ` +
      `Peter Lowe (${(peterLoweTxt.length / 1024).toFixed(1)} KB), ` +
      `EasyPrivacy (${(easyprivacyTxt.length / 1024).toFixed(1)} KB), ` +
      `Fanboy Social (${(fanboySocialTxt.length / 1024).toFixed(1)} KB), ` +
      `uAssets privacy.txt (${(uassetsPrivacyTxt.length / 1024).toFixed(1)} KB), ` +
      `EasyList PT (${(easylistPtTxt.length / 1024).toFixed(1)} KB), ` +
      `uAssets filters.txt (${(uassetsFiltersTxt.length / 1024).toFixed(1)} KB), ` +
      `uAssets quick-fixes.txt (${(uassetsQuickFixesTxt.length / 1024).toFixed(1)} KB), ` +
      `EasyList Cookie (${(easylistCookieTxt.length / 1024).toFixed(1)} KB), ` +
      `uAssets annoyances-cookies.txt (${(uassetsCookiesTxt.length / 1024).toFixed(1)} KB)`
  );

  // Compile raw MV3-compatible network candidates per source
  const easylistRaw = compileListCandidates(easylistTxt);
  const peterLoweRaw = compileListCandidates(peterLoweTxt);
  const easyprivacyRaw = compileListCandidates(easyprivacyTxt);
  const fanboySocialRaw = compileListCandidates(fanboySocialTxt);
  const uassetsPrivacyRaw = compileListCandidates(uassetsPrivacyTxt);
  const brRaw = compileListCandidates(easylistPtTxt);
  const uassetsFiltersRaw = compileListCandidates(uassetsFiltersTxt, { conservativeOnly: true });
  const uassetsQuickFixesRaw = compileListCandidates(uassetsQuickFixesTxt, { conservativeOnly: true });
  const easylistCookieRaw = compileListCandidates(easylistCookieTxt);
  const uassetsCookiesRaw = compileListCandidates(uassetsCookiesTxt);

  function mergeCandidateLists(lists) {
    const seen = new Set();
    const out = [];
    for (const list of lists) {
      for (const c of list) {
        if (seen.has(c.dedupKey)) continue;
        seen.add(c.dedupKey);
        out.push(c);
      }
    }
    return out;
  }

  // Merge core ad, privacy, and optional cookies/consent sources
  const adsRaw = mergeCandidateLists([easylistRaw, peterLoweRaw]);
  const privRaw = mergeCandidateLists([easyprivacyRaw, fanboySocialRaw, uassetsPrivacyRaw]);
  const cookiesRaw = mergeCandidateLists([easylistCookieRaw, uassetsCookiesRaw]);

  // Build Ad-Recovery / Popunder & Bypass candidate list:
  //   1. All local versioned root domains from scripts/ad-recovery-domains.txt via requestDomains (tier 1)
  //   2. Deduplicated conservative MV3 network rules from uAssets filters.txt + quick-fixes.txt
  const adRecoverySeen = new Set();
  const adRecoveryCandidates = [];

  for (const dom of localAdRecoveryDomains) {
    const rule = {
      priority: 1,
      action: { type: 'block' },
      condition: {
        requestDomains: [dom],
        excludedResourceTypes: ['main_frame'],
      },
    };
    const dedupKey = JSON.stringify({ action: rule.action, priority: rule.priority, condition: rule.condition });
    adRecoverySeen.add(dedupKey);
    adRecoveryCandidates.push({
      rule,
      isException: false,
      tier: 1,
      dedupKey,
      originTag: 'local',
    });
  }

  let uassetsFiltersUniqueAdded = 0;
  let uassetsQuickFixesUniqueAdded = 0;
  for (const c of sortCandidatesByPriority(uassetsFiltersRaw)) {
    if (adRecoverySeen.has(c.dedupKey)) continue;
    adRecoverySeen.add(c.dedupKey);
    adRecoveryCandidates.push({ ...c, originTag: 'uassets_filters' });
    uassetsFiltersUniqueAdded += 1;
  }
  for (const c of sortCandidatesByPriority(uassetsQuickFixesRaw)) {
    if (adRecoverySeen.has(c.dedupKey)) continue;
    adRecoverySeen.add(c.dedupKey);
    adRecoveryCandidates.push({ ...c, originTag: 'uassets_quick_fixes' });
    uassetsQuickFixesUniqueAdded += 1;
  }

  // Deduplicate cross-ruleset identical block rules BEFORE coalescing (always keep @@ exceptions in their own ruleset).
  // Claim order: ads_core -> privacy -> br_regional -> ad_recovery so mainstream ad networks (MGID, RevContent,
  // Teads, Taboola, Outbrain, etc.) stay blocked in ads_core even if ad_recovery is toggled off.
  const claimedBlockKeys = new Set();
  function dedupBlocksCrossRuleset(list) {
    const out = [];
    for (const c of list) {
      if (!c.isException) {
        if (claimedBlockKeys.has(c.dedupKey)) continue;
        claimedBlockKeys.add(c.dedupKey);
      }
      out.push(c);
    }
    return out;
  }

  const dedupAds = dedupBlocksCrossRuleset(sortCandidatesByPriority(adsRaw));
  const dedupPriv = dedupBlocksCrossRuleset(sortCandidatesByPriority(privRaw));
  const dedupBr = dedupBlocksCrossRuleset(sortCandidatesByPriority(brRaw));
  const dedupAdRecovery = dedupBlocksCrossRuleset(sortCandidatesByPriority(adRecoveryCandidates));
  const dedupCookies = dedupBlocksCrossRuleset(sortCandidatesByPriority(cookiesRaw));

  // Coalesce pure `requestDomains` rules into compact MV3 DNR chunks (eliminates A-Z truncation!)
  const sortedAds = coalescePureRequestDomainCandidates(dedupAds);
  const sortedPriv = coalescePureRequestDomainCandidates(dedupPriv);
  const sortedBr = coalescePureRequestDomainCandidates(dedupBr);
  const sortedAdRecovery = coalescePureRequestDomainCandidates(dedupAdRecovery);
  const sortedCookies = coalescePureRequestDomainCandidates(dedupCookies);

  /**
   * Selects up to `limit` candidates while ALWAYS preserving 100% of `@@` exceptions (tier 0)
   * and 100% of coalesced pure `requestDomains` chunks (tiers 1 & 2), then filling remaining
   * budget with anchored/generic path rules (tiers 3 & 4).
   */
  function selectBalancedSlice(sortedList, limit) {
    if (sortedList.length <= limit) return sortedList;
    const tier0 = sortedList.filter((c) => c.tier === 0);
    const tier1 = sortedList.filter((c) => c.tier === 1);
    const tier2 = sortedList.filter((c) => c.tier === 2);
    const tier3 = sortedList.filter((c) => c.tier === 3);
    const tier4 = sortedList.filter((c) => c.tier === 4);

    const picked = [...tier0, ...tier1, ...tier2];
    if (picked.length >= limit) return picked.slice(0, limit);

    const budget = limit - picked.length;
    const pathCandidates = [...tier3, ...tier4];
    return [...picked, ...pathCandidates.slice(0, budget)];
  }

  const capAdRecovery = Math.min(sortedAdRecovery.length, 3000);
  const finalAdRecovery = selectBalancedSlice(sortedAdRecovery, capAdRecovery);

  const capBr = Math.min(sortedBr.length, 2000);
  const finalBr = selectBalancedSlice(sortedBr, capBr);

  // Reserve guaranteed MV3 static quota so ALL 5 rulesets (even with opt-in `cookies` enabled) stay <= 30,000
  const capCookies = Math.min(sortedCookies.length, 3500);
  const finalCookies = selectBalancedSlice(sortedCookies, capCookies);

  const remaining = MAX_TOTAL_STATIC_RULES - finalAdRecovery.length - finalBr.length - finalCookies.length;
  const totalLarge = sortedAds.length + sortedPriv.length;

  let finalAds;
  let finalPriv;
  if (totalLarge <= remaining) {
    finalAds = sortedAds;
    finalPriv = sortedPriv;
  } else {
    const adsTarget = Math.min(sortedAds.length, Math.floor(remaining * 0.45));
    const privTarget = Math.min(sortedPriv.length, remaining - adsTarget);
    const leftover = remaining - adsTarget - privTarget;
    const adsCap = Math.min(sortedAds.length, adsTarget + leftover);
    const privCap = Math.min(sortedPriv.length, remaining - adsCap);
    finalAds = selectBalancedSlice(sortedAds, adsCap);
    finalPriv = selectBalancedSlice(sortedPriv, privCap);
  }

  const uAssetsSummary = {
    peterLoweExtracted: peterLoweRaw.length,
    privacyExtracted: uassetsPrivacyRaw.length,
    cookiesExtracted: cookiesRaw.length,
    filtersExtracted: uassetsFiltersRaw.length,
    quickFixesExtracted: uassetsQuickFixesRaw.length,
    filtersKept: finalAdRecovery.filter((c) => String(c.originTag || '').includes('uassets_filters')).length,
    quickFixesKept: finalAdRecovery.filter((c) => String(c.originTag || '').includes('uassets_quick_fixes')).length,
    totalUniqueExtracted: uassetsFiltersUniqueAdded + uassetsQuickFixesUniqueAdded,
  };

  // Assign disjoint positive IDs per ruleset
  const rulesets = {
    ads_core: assignRuleIds(finalAds, RULESET_ID_BASES.ads_core),
    privacy: assignRuleIds(finalPriv, RULESET_ID_BASES.privacy),
    br_regional: assignRuleIds(finalBr, RULESET_ID_BASES.br_regional),
    ad_recovery: assignRuleIds(finalAdRecovery, RULESET_ID_BASES.ad_recovery),
    cookies: assignRuleIds(finalCookies, RULESET_ID_BASES.cookies),
  };

  // Strict validation pass
  const globalSeenIds = new Set();
  const stats = {};
  let totalStaticRules = 0;
  for (const [name, rules] of Object.entries(rulesets)) {
    stats[name] = validateRulesetStrict(name, rules, globalSeenIds);
    totalStaticRules += stats[name].total;
  }

  if (totalStaticRules > MAX_TOTAL_STATIC_RULES) {
    throw new Error(`Static rule quota exceeded: ${totalStaticRules} > ${MAX_TOTAL_STATIC_RULES}`);
  }
  for (const name of Object.keys(stats)) {
    if (stats[name].regexCount !== 0) {
      throw new Error(`Validation failed: unexpected regexFilter in ${name}.json`);
    }
  }

  // Extract pure global cosmetic CSS (`##` with zero domain prefix, minus `#@#` global exceptions,
  // `roblox.com#@#` exceptions, and `EXCLUDED_COSMETIC_SELECTORS`).
  // Fanboy's Social network (DNR) rules stay in `privacy.json`, while its cosmetic `##` selectors
  // are intentionally excluded from `cosmetic.css` (harvesting only its `#@#` / `roblox.com#@#` exceptions).
  const globalSelectors = new Set();
  const globalExceptions = new Set();
  const globalOnlyExceptions = new Set();
  const robloxExceptions = new Set();
  extractCosmeticFromList(easylistTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(easyprivacyTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(fanboySocialTxt, globalSelectors, globalExceptions, {
    includeSelectors: false,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(uassetsPrivacyTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(easylistPtTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(uassetsFiltersTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  extractCosmeticFromList(uassetsQuickFixesTxt, globalSelectors, globalExceptions, {
    includeSelectors: true,
    globalOnlyExceptions,
    robloxExceptions,
  });
  const cosmeticResult = buildCosmeticCss(globalSelectors, globalExceptions);

  if (cosmeticResult.selectorCount < 50) {
    throw new Error(
      `Validation failed: unexpectedly low cosmetic selector count (${cosmeticResult.selectorCount})`
    );
  }
  const cosmeticSelectorTokens = new Set(
    cosmeticResult.css
      .split(/\r?\n/)
      .filter((l) => l.endsWith('{display:none!important;}'))
      .flatMap((l) => l.slice(0, -'{display:none!important;}'.length).split(','))
      .map((s) => s.trim().toLowerCase())
  );
  for (const forbiddenSel of EXCLUDED_COSMETIC_SELECTORS) {
    if (cosmeticSelectorTokens.has(forbiddenSel.toLowerCase())) {
      throw new Error(
        `Validation failed: excluded cosmetic selector "${forbiddenSel}" leaked into cosmetic.css`
      );
    }
  }

  // Write compiled artifacts
  fs.mkdirSync(EXT_RULES_DIR, { recursive: true });
  const writtenSizes = {};
  for (const [name, rules] of Object.entries(rulesets)) {
    const outPath = path.join(EXT_RULES_DIR, `${name}.json`);
    const payload = JSON.stringify(rules);
    fs.writeFileSync(outPath, payload, 'utf8');
    writtenSizes[name] = Buffer.byteLength(payload, 'utf8');
  }

  const cosmeticPath = path.join(EXT_RULES_DIR, 'cosmetic.css');
  fs.writeFileSync(cosmeticPath, cosmeticResult.css, 'utf8');
  const cosmeticBytes = Buffer.byteLength(cosmeticResult.css, 'utf8');

  const licensesTxt = buildLicensesTxt(stats, uAssetsSummary);
  fs.writeFileSync(path.join(EXT_RULES_DIR, 'THIRD_PARTY_LICENSES.txt'), licensesTxt, 'utf8');
  fs.writeFileSync(ROOT_LICENSES_FILE, licensesTxt, 'utf8');

  // Remove obsolete legacy handcrafted rule files if present
  for (const legacy of ['rules_ads.json', 'rules_analytics.json', 'rules_banners.json', 'rules_errors.json']) {
    const p = path.join(EXT_RULES_DIR, legacy);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }

  console.log('\n[Ouroboros Shield] Build Summary (MV3 DNR Coalesced + Cosmetic CSS):');
  console.log('----------------------------------------------------------------------------------------');
  let totalUniqueDomains = 0;
  for (const [name, s] of Object.entries(stats)) {
    totalUniqueDomains += s.uniqueDomains;
    const kb = (writtenSizes[name] / 1024).toFixed(1);
    const reTag = s.regexCount ? ` | regex: ${s.regexCount}` : '';
    console.log(
      `  ${(name + '.json').padEnd(18)} | rules: ${String(s.total).padStart(6)} | domains: ${String(s.uniqueDomains).padStart(6)} | block: ${String(s.blockCount).padStart(6)} | allow: ${String(s.allowCount).padStart(5)} | ${kb.padStart(7)} KB${reTag}`
    );
  }
  console.log('----------------------------------------------------------------------------------------');
  console.log(
    `  Extra sources      | Peter Lowe: ${uAssetsSummary.peterLoweExtracted} | uAssets privacy: ${uAssetsSummary.privacyExtracted} | filters: ${uAssetsSummary.filtersExtracted} | quick-fixes: ${uAssetsSummary.quickFixesExtracted}`
  );
  console.log(
    `  TOTAL STATIC DNR   | ${totalStaticRules} / ${MAX_TOTAL_STATIC_RULES} rules (${((totalStaticRules / MAX_TOTAL_STATIC_RULES) * 100).toFixed(1)}% quota) | ${totalUniqueDomains} unique coalesced domains`
  );
  console.log(
    `  cosmetic.css       | ${cosmeticResult.selectorCount} pure global selectors (${globalOnlyExceptions.size} global #@# + ${robloxExceptions.size} roblox.com#@# = ${cosmeticResult.excludedCount} unique exceptions; ${cosmeticResult.filteredByException} selectors stripped) | ${(cosmeticBytes / 1024).toFixed(1)} KB`
  );
  console.log(
    `  licenses           | ouroboros-shield-ext/rules/THIRD_PARTY_LICENSES.txt + THIRD_PARTY_LICENSES.txt`
  );
  console.log('------------------------------------------------------------------------------');
}

main().catch((err) => {
  console.error('\n[Ouroboros Shield] BUILD FAILED:', err?.stack || err?.message || err);
  process.exit(1);
});
