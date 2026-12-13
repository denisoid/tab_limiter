importScripts("domain-rules.js");

const actionApi = chrome.action || chrome.browserAction;

function getUrlPatterns(domain) {
    return [`*://${domain}/*`, `*://*.${domain}/*`];
}

// null = use global
function getEffectiveAction(domainAction, globalAction) {
    return domainAction ?? globalAction ?? LimitAction.BLOCK;
}

async function queryCountedTabs(domain, domains) {
    const tabs = await chrome.tabs.query({url: getUrlPatterns(domain)});
    if (!Object.values(domains).some(entry => getDomainConfig(entry).maxTabs === 0)) return tabs;
    return tabs.filter(tab => getDomainLimit(normalizeHostnameFromUrl(tab.url), domains));
}

async function refreshBadges(allTabs) {
    try {
        const [{domains: storedDomains, showBadge}, tabs] = await Promise.all([
            chrome.storage.sync.get({domains: {}, showBadge: false}),
            chrome.tabs.query(allTabs ? {} : {active: true}),
        ]);

        const domains = normalizeDomainRules(storedDomains);
        const countedTabs = new Map();
        // One tab may close during refresh. Let the other badge writes finish.
        await Promise.allSettled(tabs.map(async tab => {
            const tabId = tab.id;
            const limit = showBadge && getDomainLimit(normalizeHostnameFromUrl(tab.url), domains);
            if (!limit) {
                await actionApi.setBadgeText({tabId, text: ""});
                return;
            }

            if (!countedTabs.has(limit.domain)) {
                countedTabs.set(limit.domain, queryCountedTabs(limit.domain, domains));
            }
            const matchingTabs = await countedTabs.get(limit.domain);
            const left = Math.max(0, limit.maxTabs - matchingTabs.length);
            await actionApi.setBadgeBackgroundColor({tabId, color: left === 0 ? "#d93025" : "#1a73e8"});
            await actionApi.setBadgeText({tabId, text: left > 9 ? "9+" : String(left)});
        }));
    } catch (error) {
        console.debug("Could not refresh tab badges:", error);
    }
}

let badgeRefresh = null;
let badgeRefreshPending = false;
let refreshAllTabs = false;

async function drainBadgeRefreshes() {
    while (badgeRefreshPending) {
        const allTabs = refreshAllTabs;
        badgeRefreshPending = refreshAllTabs = false;
        await refreshBadges(allTabs);
    }
    badgeRefresh = null;
}

function updateBadges(allTabs = false) {
    // A previous refresh must finish writing before a new one can clear stale badges.
    badgeRefreshPending = true;
    refreshAllTabs ||= allTabs;
    badgeRefresh ??= drainBadgeRefreshes();
    return badgeRefresh;
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo.url) return;
    updateBadges();

    chrome.storage.sync.get({domains: {}, limitAction: LimitAction.BLOCK}, ({domains: storedDomains, limitAction}) => {
        const hostname = normalizeHostnameFromUrl(changeInfo.url);
        if (!hostname) return;

        const domains = normalizeDomainRules(storedDomains);
        const limit = getDomainLimit(hostname, domains);
        if (!limit) return;

        const {domain, maxTabs} = limit;
        const action = getEffectiveAction(limit.action, limitAction);

        queryCountedTabs(domain, domains).then(tabs => {
            if (tabs.length > maxTabs) {
                if (action === LimitAction.CLOSE_OLDEST) {
                    const sorted = [...tabs].sort((a, b) => a.index - b.index);
                    const oldest = sorted.find(t => t.id !== tabId) || sorted[0];
                    chrome.tabs.remove(oldest.id).catch(() => {});
                } else {
                    chrome.tabs.remove(tabId).catch(() => {});
                    chrome.notifications.create({
                        type: "basic",
                        iconUrl: "favicon-32x32.png",
                        title: "Tab Limiter",
                        message:
                            "You can open only " +
                            maxTabs +
                            " tab" +
                            (maxTabs > 1 ? "s" : "") +
                            " from " +
                            domain,
                    });
                }
            }
        }).catch(console.error);
    });
});

chrome.tabs.onActivated.addListener(() => updateBadges());
chrome.tabs.onRemoved.addListener(() => updateBadges());
chrome.tabs.onCreated.addListener((tab) => {
    updateBadges();

    chrome.storage.sync.get({totalLimit: 0, limitAction: LimitAction.BLOCK}, ({totalLimit, limitAction}) => {
        if (!totalLimit || totalLimit < 1) return;

        chrome.tabs.query({}, (tabs) => {
            const userTabs = tabs || [];
            if (userTabs.length > totalLimit) {
                if (limitAction === LimitAction.CLOSE_OLDEST) {
                    const sorted = userTabs.sort((a, b) => a.index - b.index);
                    const oldest = sorted.find(t => t.id !== tab.id) || sorted[0];
                    chrome.tabs.remove(oldest.id).catch(() => {});
                } else {
                    chrome.tabs.remove(tab.id).catch(() => {});
                    chrome.notifications.create({
                        type: "basic",
                        iconUrl: "favicon-32x32.png",
                        title: "Tab Limiter",
                        message:
                            "Maximum " +
                            totalLimit +
                            " tab" +
                            (totalLimit > 1 ? "s" : "") +
                            " allowed globally",
                    });
                }
            }
        });
    });
});
chrome.windows.onFocusChanged?.addListener(() => updateBadges());

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (changes.domains || changes.showBadge) updateBadges(true);
});

// Serialize edits from the popup and Options, which share one storage key.
let domainWrites = Promise.resolve();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "edit-domain-rule") return;

    const {changes} = message;
    const domain = normalizeHostname(message.domain);
    const write = domainWrites.then(async () => {
        const {domains: storedDomains} = await chrome.storage.sync.get({domains: {}});
        const domains = normalizeDomainRules(storedDomains);
        if (changes === null || changes.maxTabs === 0) {
            delete domains[domain];
            if (changes !== null && getDomainLimit(domain, domains)) {
                domains[domain] = {maxTabs: 0, action: null};
            }
        } else {
            domains[domain] = {...getDomainConfig(domains[domain]), ...changes};
        }
        await chrome.storage.sync.set({domains: {...domains}});
    });

    domainWrites = write.catch(() => {});
    write.then(async () => {
        await updateBadges(true);
        sendResponse({ok: true});
    }, error => sendResponse({error: error.message}));
    return true;
});

updateBadges(true);
