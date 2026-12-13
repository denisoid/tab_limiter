function localizePage() {
    document.documentElement.lang = I18n.language;
    document.documentElement.dir = I18n.direction;

    document.querySelectorAll("[data-i18n]").forEach(element => {
        element.textContent = I18n.getMessage(element.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(element => {
        element.setAttribute("aria-label", I18n.getMessage(element.dataset.i18nAria));
    });
}

const pageLocalizationReady = I18n.ready.then(localizePage);

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && changes.language) window.location.reload();
});
