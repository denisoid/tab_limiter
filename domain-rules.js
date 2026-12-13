const LimitAction = Object.freeze({BLOCK: "block", CLOSE_OLDEST: "close_oldest"});

function normalizeHostname(hostname) {
    return hostname.toLowerCase().replace(/^(?:www\.)+(?=.)/, "");
}

function normalizeHostnameFromUrl(url) {
    try {
        return normalizeHostname(new URL(url).hostname);
    } catch (_) {
        return "";
    }
}

function normalizeDomainRules(domains) {
    const rules = Object.create(null);
    for (const [storedDomain, entry] of Object.entries(domains || {})) {
        const domain = normalizeHostname(storedDomain);
        // Keep the canonical rule if a legacy www rule also exists.
        if (!Object.hasOwn(rules, domain) || storedDomain === domain) rules[domain] = entry;
    }
    return rules;
}

function getBestMatchingDomain(hostname, domains) {
    let best = null;
    for (const domain of Object.keys(domains)) {
        if (hostname === domain || hostname.endsWith("." + domain)) {
            if (!best || domain.length > best.length) best = domain;
        }
    }
    return best;
}

// Older entries store only the maximum as a number.
function getDomainConfig(entry) {
    if (typeof entry === "number") return {maxTabs: entry, action: null};
    return entry || {maxTabs: 1, action: null};
}

function getDomainLimit(hostname, domains) {
    const domain = getBestMatchingDomain(hostname, domains);
    if (!domain) return null;

    const config = getDomainConfig(domains[domain]);
    // Zero explicitly opts out of an inherited limit.
    return config.maxTabs === 0 ? null : {domain, ...config};
}

async function writeDomainRule(domain, changes) {
    const result = await chrome.runtime.sendMessage({type: "edit-domain-rule", domain, changes});
    if (!result?.ok) throw new Error(result?.error || "Could not update the domain rule.");
}
