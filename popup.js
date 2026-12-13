const message = document.getElementById("message");
const error = document.getElementById("error");
const editor = document.getElementById("editor");
const domainLabel = document.getElementById("domain");
const maxTabs = document.getElementById("max-tabs");
const decrease = document.getElementById("decrease");
const increase = document.getElementById("increase");
const unlimited = document.getElementById("unlimited");
const behavior = document.getElementById("behavior");
const action = document.getElementById("action");

let hostname;
let domain;
let rule;
let edits = Promise.resolve();

document.getElementById("options").addEventListener("click", async event => {
    event.preventDefault();
    try {
        await chrome.runtime.openOptionsPage();
        window.close();
    } catch (_) {
        error.textContent = I18n.getMessage("settingsError");
    }
});

async function refreshRule() {
    const {domains: storedDomains} = await chrome.storage.sync.get({domains: {}});
    const domains = normalizeDomainRules(storedDomains);
    rule = getDomainLimit(hostname, domains);
    domain = rule?.domain || hostname;

    domainLabel.textContent = domain;
    message.textContent = domain === hostname ? "" : I18n.getMessage("inheritedRule", "\u2068" + hostname + "\u2069");
    maxTabs.value = rule?.maxTabs ?? "";
    maxTabs.hidden = decrease.hidden = behavior.hidden = !rule;
    unlimited.hidden = Boolean(rule);
    action.value = rule?.action ?? "";
    decrease.setAttribute("aria-label", I18n.getMessage(rule?.maxTabs === 1 ? "removeLimit" : "decreaseLimit"));
    increase.setAttribute("aria-label", I18n.getMessage(rule ? "increaseLimit" : "setOne"));
    editor.hidden = false;
}

function editRule(getChanges) {
    const target = domain;
    edits = edits.then(async () => {
        // The displayed domain can change after a reset.
        if (target !== domain) return;
        const changes = getChanges();
        if (changes === undefined) return;
        error.textContent = "";
        try {
            await writeDomainRule(target, changes);
        } catch (_) {
            error.textContent = I18n.getMessage("saveError");
            maxTabs.value = rule?.maxTabs ?? "";
            action.value = rule?.action ?? "";
            return;
        }
        try {
            const focus = document.activeElement;
            await refreshRule();
            if (focus === decrease && decrease.hidden) increase.focus();
        } catch (_) {
            editor.hidden = true;
            error.textContent = I18n.getMessage("reloadError");
        }
    });
}

increase.addEventListener("click", () => editRule(() => ({maxTabs: (rule?.maxTabs ?? 0) + 1})));
decrease.addEventListener("click", () => editRule(() => {
    if (!rule) return;
    return {maxTabs: rule.maxTabs - 1};
}));
maxTabs.addEventListener("change", () => {
    if (!maxTabs.reportValidity()) return;
    const value = maxTabs.valueAsNumber;
    editRule(() => ({maxTabs: value}));
});
maxTabs.addEventListener("keydown", event => {
    if (event.key === "Enter" && maxTabs.reportValidity()) maxTabs.blur();
});
action.addEventListener("change", () => {
    const value = action.value || null;
    editRule(() => rule ? {action: value} : undefined);
});

async function initPopup() {
    try {
        await pageLocalizationReady;
        const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
        const url = tab?.url || "";
        hostname = /^https?:\/\//i.test(url) && normalizeHostnameFromUrl(url);
        if (hostname) {
            await refreshRule();
        } else {
            message.textContent = I18n.getMessage("websitesOnly");
        }
    } catch (_) {
        error.textContent = I18n.getMessage("loadError");
    }
}

initPopup();
