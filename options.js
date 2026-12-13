document.addEventListener("DOMContentLoaded", async () => {
    await pageLocalizationReady;
    const languageSelect = document.getElementById("language");
    const languageError = document.getElementById("language-error");
    languageSelect.value = I18n.selection;
    languageSelect.addEventListener("change", async () => {
        languageSelect.disabled = true;
        languageError.hidden = true;
        try {
            await chrome.storage.sync.set({language: languageSelect.value});
        } catch (_) {
            languageSelect.value = I18n.selection;
            languageError.textContent = I18n.getMessage("saveError");
            languageError.hidden = false;
        } finally {
            languageSelect.disabled = false;
        }
    });

    const domainForm = document.getElementById("domain-form");
    const domainList = document.getElementById("domain-list");

    function makeNumStepper(min, value, onChange) {
        const wrapper = document.createElement("div");
        wrapper.className = "num-stepper";
        wrapper.dir = "ltr";
        const btnDec = document.createElement("button");
        btnDec.type = "button";
        btnDec.textContent = "−";
        btnDec.setAttribute("aria-label", I18n.getMessage("decreaseValue"));
        const input = document.createElement("input");
        input.type = "number";
        input.min = String(min);
        input.setAttribute("aria-label", I18n.getMessage(min === 0 ? "globalLimit" : "maxTabs"));
        input.value = String(value);
        const btnInc = document.createElement("button");
        btnInc.type = "button";
        btnInc.textContent = "+";
        btnInc.setAttribute("aria-label", I18n.getMessage("increaseValue"));
        btnDec.addEventListener("click", () => { input.stepDown(); onChange(parseInt(input.value, 10)); });
        btnInc.addEventListener("click", () => { input.stepUp();   onChange(parseInt(input.value, 10)); });
        input.addEventListener("change",  () => { onChange(parseInt(input.value, 10)); });
        wrapper.append(btnDec, input, btnInc);
        return wrapper;
    }

    const showBadgeCheckbox = document.getElementById("show-badge");

    const totalLimitStepper = makeNumStepper(0, 0, (val) => {
        chrome.storage.sync.set({totalLimit: Number.isFinite(val) && val >= 0 ? val : 0});
    });
    document.getElementById("total-limit").replaceWith(totalLimitStepper);
    const totalLimitInput = totalLimitStepper.querySelector("input");

    function normalizeDomainInput(input) {
        const value = (input || "").trim();
        return value.includes("://")
            ? normalizeHostnameFromUrl(value)
            : normalizeHostname(value.split("/")[0]);
    }

    const maxTabsInput = document.getElementById("max-tabs");
    const [stepDec, stepInc] = maxTabsInput.closest(".num-stepper").querySelectorAll("button");
    stepDec.addEventListener("click", () => maxTabsInput.stepDown());
    stepInc.addEventListener("click", () => maxTabsInput.stepUp());

    chrome.storage.sync.get(
        {domains: {}, showBadge: false, totalLimit: 0, limitAction: LimitAction.BLOCK},
        ({domains, showBadge, totalLimit, limitAction}) => {
            showBadgeCheckbox.checked = !!showBadge;
            totalLimitInput.value = totalLimit;

            const radio = document.querySelector(`input[name="limit-action"][value="${limitAction}"]`);
            if (radio) radio.checked = true;
            else document.getElementById("action-block").checked = true;

            render(normalizeDomainRules(domains));
        });

    showBadgeCheckbox.addEventListener("change", () => {
        chrome.storage.sync.set({showBadge: showBadgeCheckbox.checked});
    });

    document.querySelectorAll('input[name="limit-action"]').forEach(radio => {
        radio.addEventListener("change", () => {
            if (radio.checked) chrome.storage.sync.set({limitAction: radio.value});
        });
    });


    domainForm.addEventListener("submit", (event) => {
        event.preventDefault();

        const domainRaw = domainForm.domain.value;
        const domain = normalizeDomainInput(domainRaw);
        const maxTabs = parseInt(domainForm["max-tabs"].value, 10);
        if (!domain || !Number.isFinite(maxTabs) || maxTabs < 1) return;

        writeDomainRule(domain, {maxTabs, action: null}).then(() => {
            domainForm.domain.value = "";
            refreshDomainList();
        }).catch(console.error);
    });

    function refreshDomainList() {
        chrome.storage.sync.get({domains: {}}, ({domains}) => render(normalizeDomainRules(domains)));
    }

    window.addEventListener("focus", refreshDomainList);

    const domainSection = document.getElementById("domain-section");

    function render(domains) {
        domainList.innerHTML = "";
        domainSection.hidden = Object.keys(domains).length === 0;

        for (const domain in domains) {
            const cfg = getDomainConfig(domains[domain]);

            const tr = document.createElement("tr");

            const tdDomain = document.createElement("td");
            tdDomain.textContent = domain;
            tdDomain.dir = "ltr";

            const tdTabs = document.createElement("td");
            if (cfg.maxTabs === 0) {
                tdTabs.textContent = I18n.getMessage("noLimit");
            } else {
                tdTabs.appendChild(makeNumStepper(1, cfg.maxTabs, (val) => {
                    if (!Number.isFinite(val) || val < 1) return;
                    writeDomainRule(domain, {maxTabs: val}).catch(console.error);
                }));
            }

            const tdAction = document.createElement("td");
            const select = document.createElement("select");
            select.setAttribute("aria-label", I18n.getMessage("behavior"));
            [
                {value: "", label: I18n.getMessage("globalShort")},
                {value: LimitAction.BLOCK, label: I18n.getMessage("blockShort")},
                {value: LimitAction.CLOSE_OLDEST, label: I18n.getMessage("closeShort")},
            ].forEach(({value, label}) => {
                const opt = document.createElement("option");
                opt.value = value;
                opt.textContent = label;
                if ((cfg.action ?? "") === value) opt.selected = true;
                select.appendChild(opt);
            });
            select.addEventListener("change", () => {
                writeDomainRule(domain, {action: select.value || null}).catch(console.error);
            });
            if (cfg.maxTabs === 0) tdAction.textContent = "—";
            else tdAction.appendChild(select);

            const tdRemove = document.createElement("td");
            const removeButton = document.createElement("button");
            removeButton.type = "button";
            removeButton.className = "secondary";
            removeButton.textContent = "×";
            removeButton.setAttribute("aria-label", I18n.getMessage(cfg.maxTabs === 0 ? "restoreInherited" : "removeRule"));
            if (cfg.maxTabs === 0) removeButton.title = I18n.getMessage("restoreInherited");
            removeButton.addEventListener("click", () => {
                writeDomainRule(domain, null).then(refreshDomainList).catch(console.error);
            });
            tdRemove.appendChild(removeButton);

            tr.appendChild(tdDomain);
            tr.appendChild(tdTabs);
            tr.appendChild(tdAction);
            tr.appendChild(tdRemove);
            domainList.appendChild(tr);
        }
    }
});
