// Runs before first paint (see index.html). Keep it tiny and dependency-free.
(function () {
  var root = document.documentElement;
  var scheme = null;
  var locale = null;
  try {
    scheme = localStorage.getItem('turs.scheme');
    locale = localStorage.getItem('turs.locale');
  } catch {
    /* storage blocked: fall back to system defaults */
  }
  if (scheme === 'light' || scheme === 'dark') {
    document.querySelector('meta[name="color-scheme"]').content = scheme;
  }
  if (locale !== 'ar' && locale !== 'en') {
    locale = (navigator.language || 'ar').toLowerCase().indexOf('ar') === 0 ? 'ar' : 'en';
  }
  root.lang = locale;
  root.dir = locale === 'ar' ? 'rtl' : 'ltr';
})();
