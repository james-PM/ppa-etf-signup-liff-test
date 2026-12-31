(function initializePressPlayAnalytics(global, document) {
  "use strict";

  const config = global.PPA_ANALYTICS_CONFIG;
  if (!config?.enabled) return;

  const gaId = config.gaMeasurementId;
  const gtmId = config.gtmContainerId;
  if (!/^G-[A-Z0-9]+$/.test(gaId) || !/^GTM-[A-Z0-9]+$/.test(gtmId)) return;

  global.dataLayer = global.dataLayer || [];
  global.dataLayer.push({
    "gtm.start": Date.now(),
    event: "gtm.js",
  });

  if (!document.querySelector("script[data-ppa-gtm]")) {
    const gtmScript = document.createElement("script");
    gtmScript.async = true;
    gtmScript.dataset.ppaGtm = gtmId;
    gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.append(gtmScript);
  }

  if (!config.loadGoogleAnalyticsDirectly) return;

  global.gtag = global.gtag || function gtag() {
    global.dataLayer.push(arguments);
  };
  global.gtag("js", new Date());
  global.gtag("config", gaId);

  if (!document.querySelector("script[data-ppa-ga]")) {
    const gaScript = document.createElement("script");
    gaScript.async = true;
    gaScript.dataset.ppaGa = gaId;
    gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    document.head.append(gaScript);
  }
})(globalThis, document);
