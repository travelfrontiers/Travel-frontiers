(() => {
    const requested = new URLSearchParams(location.search).get('lang');
    const lang = ['pt', 'en', 'fr'].includes(requested) ? requested : 'pt';
    document.documentElement.lang = lang;
    document.querySelectorAll('nav a[lang]').forEach(a => { a.hash = ''; });
    for (const article of document.querySelectorAll('article[lang]')) {
        article.hidden = article.lang !== lang;
        article.classList.toggle('active', !article.hidden);
        if (!article.hidden) document.title = article.querySelector('h1').textContent + ' | Travel Frontiers';
    }
    document.querySelector('nav a[lang="' + lang + '"]').setAttribute('aria-current', 'page');
    document.getElementById('home').href = lang === 'pt' ? '/' : '/' + lang + '/';
})();
