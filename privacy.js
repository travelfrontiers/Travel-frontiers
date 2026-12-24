window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
window.gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
});

// Gestor de Cookies RGPD - Travel Frontiers
class CookieManager {
    constructor() {
        this.cookieName = 'tf_cookie_consent';
        this.cookieExpiry = 365; // dias
        this.init();
    }

    init() {
        // Verificar se já existe consentimento
        if (!this.hasConsent()) {
            this.showBanner();
        } else {
            this.showFloatingButton();
            this.loadConsentedCookies();
        }

        this.bindEvents();
        if (location.hash === '#cookie-settings') this.showModal();
        window.addEventListener('hashchange', () => {
            if (location.hash === '#cookie-settings') this.showModal();
        });
    }

    bindEvents() {
        // Banner buttons
        document.getElementById('cookieAcceptAll')?.addEventListener('click', () => this.acceptAll());
        document.getElementById('cookieRejectAll')?.addEventListener('click', () => this.rejectAll());
        document.getElementById('cookieSettings')?.addEventListener('click', () => this.showModal());

        // Modal events
        document.getElementById('cookieModalClose')?.addEventListener('click', () => this.hideModal());
        document.getElementById('cookieSaveSettings')?.addEventListener('click', () => this.saveSettings());

        // Floating button
        document.getElementById('reviewCookies')?.addEventListener('click', () => this.showModal());

        // Click outside modal to close
        document.getElementById('cookieModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'cookieModal') {
                this.hideModal();
            }
        });
    }

    showBanner() {
        const banner = document.getElementById('cookieBanner');
        if (banner) {
            banner.style.display = 'block';
        }
    }

    hideBanner() {
        const banner = document.getElementById('cookieBanner');
        if (banner) {
            banner.style.display = 'none';
        }
        this.showFloatingButton();
    }

    showFloatingButton() {
        const floatingBtn = document.getElementById('cookieSettings-float');
        if (floatingBtn) {
            floatingBtn.style.display = 'block';
        }
    }

    showModal() {
        const modal = document.getElementById('cookieModal');
        if (modal) {
            // Carregar configurações atuais
            this.loadCurrentSettings();
            modal.showModal();
        }
    }

    hideModal() {
        const modal = document.getElementById('cookieModal');
        if (modal) {
            modal.close();
        }
    }

    loadCurrentSettings() {
        const consent = this.getConsent();
        document.getElementById('analytics').checked = Boolean(consent?.analytics);
        document.getElementById('marketing').checked = Boolean(consent?.marketing);
    }

    acceptAll() {
        const consent = {
            essential: true,
            analytics: true,
            marketing: true,
            timestamp: new Date().toISOString()
        };
        this.saveConsent(consent);
        this.hideBanner();
        this.loadConsentedCookies();
        this.triggerGTMEvent('cookie_consent_all');
    }

    rejectAll() {
        const consent = {
            essential: true,
            analytics: false,
            marketing: false,
            timestamp: new Date().toISOString()
        };
        this.saveConsent(consent);
        this.hideBanner();
        this.loadConsentedCookies();
        this.triggerGTMEvent('cookie_consent_reject');
    }

    saveSettings() {
        const consent = {
            essential: true, // sempre true
            analytics: document.getElementById('analytics').checked,
            marketing: document.getElementById('marketing').checked,
            timestamp: new Date().toISOString()
        };

        this.saveConsent(consent);
        this.hideModal();
        this.hideBanner();
        this.loadConsentedCookies();

        // Trigger GTM event
        this.triggerGTMEvent('cookie_consent_custom', consent);

        // Show success message
        this.showNotification(({ en: 'Cookie choices saved.', fr: 'Préférences enregistrées.' })[document.documentElement.lang] || 'Preferências guardadas.');
    }

    saveConsent(consent) {
        const previous = this.getConsent();
        const consentString = encodeURIComponent(JSON.stringify(consent));
        const expiry = new Date();
        expiry.setTime(expiry.getTime() + (this.cookieExpiry * 24 * 60 * 60 * 1000));

        document.cookie = `${this.cookieName}=${consentString}; expires=${expiry.toUTCString()}; path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
        // Unload already-running tags when a visitor withdraws permission.
        if (window.gtmLoaded && ((previous?.analytics && !consent.analytics) ||
            (previous?.marketing && !consent.marketing))) {
            if (location.hash === '#cookie-settings') history.replaceState(null, '', location.pathname + location.search);
            location.reload();
        }
    }

    getConsent() {
        const cookies = document.cookie.split(';');
        for (let cookie of cookies) {
            const [name, value] = cookie.trim().split('=');
            if (name === this.cookieName) {
                try {
                    return JSON.parse(decodeURIComponent(value));
                } catch (e) {
                    console.warn('Erro ao parse do consentimento de cookies:', e);
                    return null;
                }
            }
        }
        return null;
    }

    hasConsent() {
        return this.getConsent() !== null;
    }

    loadConsentedCookies() {
        const consent = this.getConsent();
        if (!consent) return;

        window.gtag('consent', 'update', {
            analytics_storage: consent.analytics ? 'granted' : 'denied',
            ad_storage: consent.marketing ? 'granted' : 'denied',
            ad_user_data: consent.marketing ? 'granted' : 'denied',
            ad_personalization: consent.marketing ? 'granted' : 'denied'
        });

        if ((consent.analytics || consent.marketing) && !window.gtmLoaded) {
            window.gtmLoaded = true;
            window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
            const script = document.createElement('script');
            script.async = true;
            script.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-57MRLGPN';
            document.head.append(script);
        }
        this.triggerGTMEvent('cookie_consent_loaded', consent);
    }

    triggerGTMEvent(eventName, consentData = null) {
        if (typeof dataLayer !== 'undefined') {
            const eventData = {
                'event': eventName,
                'timestamp': new Date().toISOString()
            };

            if (consentData) {
                eventData.cookie_consent = consentData;
            }

            dataLayer.push(eventData);
        }
    }

    showNotification(message) {
        // Criar notificação temporária
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: #27ae60;
            color: white;
            padding: 15px 20px;
            border-radius: 6px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            z-index: 10002;
            animation: slideInRight 0.3s ease-out;
        `;
        notification.textContent = message;

        // Adicionar CSS de animação se não existir
        if (!document.querySelector('#cookie-notification-styles')) {
            const style = document.createElement('style');
            style.id = 'cookie-notification-styles';
            style.textContent = `
                @keyframes slideInRight {
                    from { transform: translateX(100%); opacity: 0; }
                    to { transform: translateX(0); opacity: 1; }
                }
            `;
            document.head.appendChild(style);
        }

        document.body.appendChild(notification);

        // Remover após 3 segundos
        setTimeout(() => {
            notification.style.animation = 'slideInRight 0.3s ease-out reverse';
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    // Método público para verificar consentimento específico
    hasConsentFor(type) {
        const consent = this.getConsent();
        return consent ? consent[type] === true : false;
    }

    // Método para resetar consentimento (útil para desenvolvimento)
    resetConsent() {
        document.cookie = `${this.cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;`;
        location.reload();
    }
}

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', function() {
    window.cookieManager = new CookieManager();
});

// Chat is a separate, one-page request. Cookie choices never start it.
function prepareChat() {
    const launcher = document.getElementById('tfChat');
    if (!launcher) return;
    const button = document.getElementById('startChat');
    const text = button.querySelector('span');
    const alternative = document.getElementById('chatAlternative');
    launcher.hidden = false;
    button.addEventListener('click', () => {
        if (document.getElementById('tars-widget-script')) return;
        button.disabled = true;
        text.textContent = 'A ligar ao Tars…';
        alternative.hidden = true;
        window.tarsSettings = { convid: 'oORlVw' };
        const script = document.createElement('script');
        script.id = 'tars-widget-script';
        script.async = true;
        script.referrerPolicy = 'no-referrer';
        script.src = 'https://tars-file-upload.s3.amazonaws.com/bulb/js/widget.js';
        const slow = setTimeout(() => {
            text.textContent = 'A aguardar o Tars…';
            alternative.hidden = false;
        }, 8000);
        script.onload = () => {
            clearTimeout(slow);
            launcher.hidden = true;
        };
        script.onerror = () => {
            clearTimeout(slow);
            script.remove();
            text.textContent = 'Tentar chat novamente';
            button.disabled = false;
            alternative.hidden = false;
        };
        document.head.append(script);
    });
}
document.addEventListener('DOMContentLoaded', prepareChat);
