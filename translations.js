const I18n = (() => {
    const supportedLanguages = ["en", "es", "pt_BR", "uk", "ar", "id", "ja", "fr", "ru", "de"];
    const catalogs = new Map();
    let selectedLanguage = "";
    let messages = null;
    let defaults = null;
    let revision = 0;

    function loadCatalog(language) {
        if (!catalogs.has(language)) {
            const pending = fetch(chrome.runtime.getURL(`_locales/${language}/messages.json`))
                .then(response => {
                    if (!response.ok) throw new Error("Could not load translations.");
                    return response.json();
                }).catch(error => {
                    catalogs.delete(language);
                    throw error;
                });
            catalogs.set(language, pending);
        }
        return catalogs.get(language);
    }

    async function setLanguage(language) {
        const currentRevision = ++revision;
        const selected = supportedLanguages.includes(language) ? language : "";
        let translated = null;
        let english = null;
        if (selected) {
            [translated, english] = await Promise.all([loadCatalog(selected), loadCatalog("en")]);
        }
        if (currentRevision !== revision) return;
        selectedLanguage = selected;
        messages = translated;
        defaults = english;
    }

    const api = {
        get language() {
            return (selectedLanguage || chrome.i18n.getUILanguage()).replace("_", "-");
        },
        get direction() {
            return selectedLanguage ? (selectedLanguage === "ar" ? "rtl" : "ltr")
                : chrome.i18n.getMessage("@@bidi_dir");
        },
        get selection() { return selectedLanguage; },
        getMessage(key, substitutions = []) {
            if (!messages) return chrome.i18n.getMessage(key, substitutions);
            const entry = messages[key] || defaults[key];
            if (!entry) return chrome.i18n.getMessage(key, substitutions);
            const values = Array.isArray(substitutions) ? substitutions : [substitutions];
            return entry.message.replace(/\$(\w+)\$/g, (_match, name) => {
                const position = entry.placeholders[name.toLowerCase()].content.slice(1);
                return values[Number(position) - 1] ?? "";
            });
        },
        ready: null,
    };

    api.ready = chrome.storage.sync.get({language: ""})
        .then(({language}) => setLanguage(language)).catch(console.error);
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "sync" && changes.language) {
            api.ready = setLanguage(changes.language.newValue).catch(console.error);
        }
    });
    return api;
})();
