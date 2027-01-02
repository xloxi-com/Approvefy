/**
 * Admin Settings → Store section labels (guest checkout + logged-in customers).
 * Follows the merchant's effective default storefront language where we have strings.
 */
import { normalizeLangCode } from "./languages";

export type SettingsStoreUiStrings = {
    storeSettingCardTitle: string;
    guestCheckoutHeading: string;
    guestCheckoutSectionHelp: string;
    redirectGuestsLabel: string;
    redirectGuestsHelp: string;
    accountIconRedirectDestinationWarning: string;
    nativeAccountMenuHeading: string;
    nativeAccountMenuHelp: string;
    nativeAccountMenuSignedInNote: string;
    nativeAccountMenuSelectLabel: string;
    nativeAccountMenuRefreshLabel: string;
    nativeAccountMenuAddRegisterLabel: string;
    nativeAccountMenuConfirmHeading: string;
    nativeAccountMenuConfirmBody: string;
    nativeAccountMenuConfirmAction: string;
    nativeAccountMenuCancelLabel: string;
    nativeAccountMenuScopesHeading: string;
    nativeAccountMenuManualHeading: string;
    nativeAccountMenuStatusPresent: string;
    nativeAccountMenuStatusMissing: string;
    nativeAccountMenuRemoveRegisterLabel: string;
    nativeAccountMenuRemoveConfirmHeading: string;
    nativeAccountMenuRemoveConfirmBody: string;
    nativeAccountMenuRemoveConfirmAction: string;
    customerLoginHeading: string;
    customerLoginSectionHelp: string;
    postLoginRedirectLabel: string;
    postLoginRedirectHelp: string;
    customerAccountHeading: string;
    customerAccountSectionHelp: string;
    showAuthTabsLabel: string;
    showAuthTabsHelp: string;
    redirectUrlLabel: string;
    redirectUrlPlaceholder: string;
    redirectUrlHelp: string;
    loggedInCustomersHeading: string;
    blockLoggedInLabel: string;
    blockLoggedInHelp: string;
    popupMessageLabel: string;
    popupMessageHelp: string;
    approvalPopupHeading: string;
    approvalPopupHelp: string;
    showApprovalPopupLabel: string;
    showApprovalPopupHelp: string;
    approvalPopupTitleLabel: string;
    approvalPopupPendingLabel: string;
    approvalPopupPendingHelp: string;
    approvalPopupRegisterLabel: string;
    approvalPopupSignInLabel: string;
    previewPopupButtonLabel: string;
    previewPopupCloseLabel: string;
    previewPopupDisclaimer: string;
    registrationPageHeading: string;
    registrationPageSectionHelp: string;
    registrationPageWarningHeading: string;
    registrationPageStatusPublished: string;
    registrationPageStatusUnpublished: string;
    registrationPageStatusMissing: string;
    registrationPageStatusCustom: string;
    registrationPageStatusUnknown: string;
    viewRegistrationPageLabel: string;
    checkoutExperienceHeading: string;
    checkoutExperienceHelp: string;
    checkoutExperienceLabel: string;
    experiencePopupLabel: string;
    experiencePopupHelp: string;
    experienceRedirectLabel: string;
    experienceRedirectHelp: string;
    experienceNativeLabel: string;
    experienceNativeHelp: string;
    experienceRecommendedBadge: string;
    experienceLegacyBannerHeading: string;
    experienceLegacyBannerBody: string;
    experienceNativeInactiveBannerHeading: string;
    experienceNativeInactiveBannerBody: string;
    /** Default storefront popup when the merchant has not customized the message. */
    defaultLoggedInBlockedMessage: string;
    priceVisibilityHeading: string;
    priceVisibilityHelp: string;
    priceVisibilitySecurityHeading: string;
    priceVisibilitySecurityNotice: string;
    priceRestrictionEnableLabel: string;
    priceRestrictionEnableHelp: string;
    priceVisibilityWhoCanSeeLabel: string;
    priceVisibilityLoggedIn: string;
    priceVisibilityShopifyB2b: string;
    priceVisibilityApprovefyApproved: string;
    priceHidePurchaseLabel: string;
    priceHidePurchaseHelp: string;
    priceLoginButtonTextLabel: string;
    priceRegisterButtonTextLabel: string;
    pricePendingMessageLabel: string;
    priceRejectedMessageLabel: string;
    priceB2bMessageLabel: string;
    priceUnavailableMessageLabel: string;
    priceResetMessagesLabel: string;
    priceVisibilityThemeNotice: string;
    priceVisibilityCheckoutNotice: string;
    priceThemeCompatHeading: string;
    priceThemeCompatHelp: string;
    priceThemeStatusVerified: string;
    priceThemeStatusPartial: string;
    priceThemeStatusUnsupported: string;
    priceThemeNameLabel: string;
    priceThemeNameUnknown: string;
    priceCustomPriceSelectorsLabel: string;
    priceCustomCardSelectorsLabel: string;
    priceCustomPurchaseSelectorsLabel: string;
    priceCustomSelectorsHelp: string;
    priceCustomizeMessagesHeading: string;
    priceAdvancedThemeHeading: string;
};

/** English built-in default (DB / legacy); used to swap in a localized default in the loader. */
export const BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE =
    "Please complete the registration form after your order.";

const EN: SettingsStoreUiStrings = {
    storeSettingCardTitle: "Store Setting",
    guestCheckoutHeading: "Guest checkout",
    guestCheckoutSectionHelp: "Redirect unauthorized shoppers away from checkout and Buy it now.",
    redirectGuestsLabel: "Redirect guests away from checkout and Buy it now",
    redirectGuestsHelp: "Requires the app embed or Registration Form block in your theme.",
    accountIconRedirectDestinationWarning:
        "Your registration page is missing or unpublished. Account-icon redirect stays on native Shopify navigation until the page is available. Publish state is independent of this setting.",
    nativeAccountMenuHeading: "Native Shopify account menu",
    nativeAccountMenuHelp: "Select the Online Store menu used by Shopify’s account component (usually customer-account-main-menu), then add or remove your registration page link.",
    nativeAccountMenuSignedInNote:
        "Shopify controls the native sheet layout. Shared menu links can also appear for signed-in customers.",
    nativeAccountMenuSelectLabel: "Customer account menu",
    nativeAccountMenuRefreshLabel: "Refresh menu status",
    nativeAccountMenuAddRegisterLabel: "Add Register link to menu",
    nativeAccountMenuConfirmHeading: "Update customer account menu?",
    nativeAccountMenuConfirmBody:
        "Approvefy will add one Register item pointing at your published registration page. Existing menu items, IDs, order, nested links, Orders, and Profile are preserved. Duplicates are skipped.",
    nativeAccountMenuConfirmAction: "Confirm and add Register",
    nativeAccountMenuCancelLabel: "Cancel",
    nativeAccountMenuScopesHeading: "Navigation permissions required",
    nativeAccountMenuManualHeading: "Manual setup",
    nativeAccountMenuStatusPresent: "Register link is on this menu",
    nativeAccountMenuStatusMissing: "Register link is not on this menu yet",
    nativeAccountMenuRemoveRegisterLabel: "Remove Register link from menu",
    nativeAccountMenuRemoveConfirmHeading: "Remove Register from customer account menu?",
    nativeAccountMenuRemoveConfirmBody: "Approvefy will remove only menu items that point to your registration page. Orders, Profile, and all other links stay.",
    nativeAccountMenuRemoveConfirmAction: "Confirm and remove Register",
    customerLoginHeading: "Customer login",
    customerLoginSectionHelp: "Where shoppers go after they sign in.",
    postLoginRedirectLabel: "After login, send customers to",
    postLoginRedirectHelp:
      "Store path only, e.g. / or /pages/customer-registration.",
    customerAccountHeading: "Customer account",
    customerAccountSectionHelp:
        "Add a Register link to Shopify’s customer account menu. The Header Register app block remains available.",
    showAuthTabsLabel: "Show Log in / Sign up tabs on the registration form",
    showAuthTabsHelp: "Turn off to show only the registration form.",
    redirectUrlLabel: "Registration form page URL",
    redirectUrlPlaceholder: "/pages/customer-registration or https://…",
    redirectUrlHelp: "Must be a published Online Store page. Native checkout validation stays active.",
    loggedInCustomersHeading: "Logged-in customers",
    blockLoggedInLabel: "Redirect customers without the approved tag",
    blockLoggedInHelp: "Requires guest checkout redirect.",
    popupMessageLabel: "Popup message",
    popupMessageHelp: "Shown before checkout to guests and unauthorized customers.",
    approvalPopupHeading: "Checkout approval popup",
    approvalPopupHelp:
        "Shown on the storefront before checkout where Theme App Extensions can intercept.",
    showApprovalPopupLabel: "Enable approval popup",
    showApprovalPopupHelp: "When off, customers redirect without a popup. Labels are kept.",
    approvalPopupTitleLabel: "Popup title",
    approvalPopupPendingLabel: "Pending approval message",
    approvalPopupPendingHelp: "Shown to signed-in customers with a pending registration.",
    approvalPopupRegisterLabel: "Register button label",
    approvalPopupSignInLabel: "Sign in button label",
    previewPopupButtonLabel: "Preview",
    previewPopupCloseLabel: "Close",
    previewPopupDisclaimer:
        "Admin preview only. Register opens your registration page; Sign in uses Shopify authentication.",
    registrationPageHeading: "Registration page",
    registrationPageSectionHelp: "Page used for registration and checkout redirects.",
    registrationPageWarningHeading: "Registration page unavailable",
    registrationPageStatusPublished: "Published",
    registrationPageStatusUnpublished: "Unpublished",
    registrationPageStatusMissing: "Missing",
    registrationPageStatusCustom: "Custom URL",
    registrationPageStatusUnknown: "Unknown",
    viewRegistrationPageLabel: "View registration page",
    checkoutExperienceHeading: "Checkout experience",
    checkoutExperienceHelp:
        "How unauthorized shoppers are handled on the storefront. Native Cart & Checkout Validation stays the server-side authority.",
    checkoutExperienceLabel: "When checkout is blocked",
    experiencePopupLabel: "Show approval popup",
    experiencePopupHelp: "Recommended. Dual-CTA popup before checkout where Theme App Extensions can intercept.",
    experienceRedirectLabel: "Redirect to registration page",
    experienceRedirectHelp: "Send unauthorized shoppers straight to your registration page.",
    experienceNativeLabel: "Shopify native message only",
    experienceNativeHelp: "No storefront popup or redirect. Native checkout validation shows Shopify’s message.",
    experienceRecommendedBadge: "Recommended",
    experienceLegacyBannerHeading: "Storefront-only protection",
    experienceLegacyBannerBody:
        "Native Checkout Protection is off. This mode still intercepts on the storefront. Enable Tag or Strict B2B protection for authoritative server-side blocking.",
    experienceNativeInactiveBannerHeading: "Native protection not verified active",
    experienceNativeInactiveBannerBody:
        "Checkout Protection is configured but not confirmed active remotely. Storefront experience still applies; fix sync under Checkout Protection if needed.",
    defaultLoggedInBlockedMessage: BUILTIN_EN_LOGGED_IN_BLOCKED_MESSAGE,
    priceVisibilityHeading: "Price visibility",
    priceVisibilityHelp:
        "Hide storefront prices until a shopper meets the selected access rule.",
    priceVisibilitySecurityHeading: "Storefront hiding is not confidential pricing",
    priceVisibilitySecurityNotice:
        "This hides prices on the storefront only. Public Shopify product data can still expose catalog prices. Confidential B2B pricing requires Shopify catalogs or price lists.",
    priceRestrictionEnableLabel: "Enable price restriction",
    priceRestrictionEnableHelp: "When off, themes show prices normally.",
    priceVisibilityWhoCanSeeLabel: "Who can see prices?",
    priceVisibilityLoggedIn: "All logged-in customers",
    priceVisibilityShopifyB2b: "Shopify B2B customers",
    priceVisibilityApprovefyApproved: "Approvefy-approved customers only",
    priceHidePurchaseLabel: "Hide purchase buttons for restricted customers",
    priceHidePurchaseHelp:
        "Direct purchase attempts still depend on Checkout Protection.",
    priceLoginButtonTextLabel: "Guest login message",
    priceRegisterButtonTextLabel: "Registration-required message",
    pricePendingMessageLabel: "Pending approval message",
    priceRejectedMessageLabel: "Rejected account message",
    priceB2bMessageLabel: "B2B access-required message",
    priceUnavailableMessageLabel: "Unavailable price message",
    priceResetMessagesLabel: "Reset messages to default",
    priceVisibilityThemeNotice:
        "Price hiding uses shared theme price hosts plus any custom selectors. Dawn, Horizon, and Trade are verified from the published theme name. Other themes stay Partial until coverage is confirmed.",
    priceVisibilityCheckoutNotice:
        "Keep Checkout Protection on if restricted customers must also be blocked from checkout.",
    priceThemeCompatHeading: "Theme compatibility",
    priceThemeCompatHelp:
        "Status is based on the published theme name. Confirm coverage on the live theme before relying on price hiding.",
    priceThemeStatusVerified: "Supported",
    priceThemeStatusPartial: "Partial",
    priceThemeStatusUnsupported: "Unsupported",
    priceThemeNameLabel: "Published theme",
    priceThemeNameUnknown: "Published theme name is not available yet.",
    priceCustomPriceSelectorsLabel: "Custom price selectors",
    priceCustomCardSelectorsLabel: "Custom product card selectors",
    priceCustomPurchaseSelectorsLabel: "Custom purchase button selectors",
    priceCustomSelectorsHelp: "Optional comma-separated CSS selectors. Leave blank to use the built-in adapter.",
    priceCustomizeMessagesHeading: "Customize messages",
    priceAdvancedThemeHeading: "Advanced theme settings",
};

const BY_LANG: Record<string, Partial<SettingsStoreUiStrings>> = {
    fr: {
        storeSettingCardTitle: "Paramètres de la boutique",
        guestCheckoutHeading: "Commande invité",
        guestCheckoutSectionHelp:
            "Redirigez les acheteurs non autorisés hors du paiement et de « Acheter maintenant ».",
        redirectGuestsLabel: "Rediriger les invités loin du paiement et de « Acheter maintenant »",
        redirectGuestsHelp: "Activez l’intégration d’application (ou le bloc Formulaire d’inscription) dans votre thème.",
        accountIconRedirectDestinationWarning:
            "Votre page d’inscription est manquante ou non publiée. La redirection de l’icône compte conserve la navigation Shopify native tant que la page n’est pas disponible. L’état de publication est indépendant de ce réglage.",
        nativeAccountMenuHeading: "Menu de compte Shopify natif",
        nativeAccountMenuHelp:
            "Horizon, Hyper et les autres thèmes avec le composant de compte Shopify affichent les liens d’un menu Boutique en ligne (souvent customer-account-main-menu). Ajoutez votre page d’inscription Approvefy publiée à ce menu au lieu de remplacer la feuille native.",
        nativeAccountMenuSignedInNote:
            "Shopify contrôle la mise en page de la feuille native. Les liens partagés du menu peuvent aussi apparaître pour les clients connectés.",
        nativeAccountMenuSelectLabel: "Menu de compte client",
        nativeAccountMenuRefreshLabel: "Actualiser l’état du menu",
        nativeAccountMenuAddRegisterLabel: "Ajouter le lien S’inscrire au menu",
        nativeAccountMenuConfirmHeading: "Mettre à jour le menu de compte client ?",
        nativeAccountMenuConfirmBody:
            "Approvefy ajoutera un élément S’inscrire pointant vers votre page d’inscription publiée. Les éléments existants, identifiants, ordre, liens imbriqués, Commandes et Profil sont conservés. Les doublons sont ignorés.",
        nativeAccountMenuConfirmAction: "Confirmer et ajouter S’inscrire",
        nativeAccountMenuCancelLabel: "Annuler",
        nativeAccountMenuScopesHeading: "Autorisations de navigation requises",
        nativeAccountMenuManualHeading: "Configuration manuelle",
        nativeAccountMenuStatusPresent: "Le lien S’inscrire est présent dans ce menu",
        nativeAccountMenuStatusMissing: "Le lien S’inscrire n’est pas encore dans ce menu",
        nativeAccountMenuRemoveRegisterLabel: "Retirer le lien S’inscrire du menu",
        nativeAccountMenuRemoveConfirmHeading: "Retirer S’inscrire du menu de compte client ?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy retirera uniquement les éléments pointant vers votre page d’inscription. Commandes, Profil et les autres liens restent. Changer l’expérience du compte client ne retire pas automatiquement les liens de navigation.",
        nativeAccountMenuRemoveConfirmAction: "Confirmer et retirer S’inscrire",
        customerLoginHeading: "Connexion client",
        customerLoginSectionHelp: "Type de compte et destination des acheteurs après connexion.",
        postLoginRedirectLabel: "Après connexion, envoyer les clients vers",
        postLoginRedirectHelp:
            "Chemin de la boutique uniquement, p. ex. / ou /pages/customer-registration. Indépendant des redirections de l’icône compte.",
        customerAccountHeading: "Compte client",
        customerAccountSectionHelp:
            "Expérience Connexion / Inscription préférée pour les clients non connectés. Le balisage du thème à l’exécution décide si le menu Approvefy peut remplacer un contrôle de compte traditionnel.",
        showAuthTabsLabel: "Afficher les onglets Connexion / Inscription sur le formulaire",
        showAuthTabsHelp:
            "Si activé, les invités voient un interrupteur Connexion / Inscription au-dessus du formulaire. Désactivez pour n’afficher que le formulaire d’inscription.",
        redirectUrlLabel: "URL de la page du formulaire d’inscription",
        redirectUrlPlaceholder: "/pages/contact ou https://…",
        redirectUrlHelp: "Destination des invités lorsqu’ils sont bloqués.",
        loggedInCustomersHeading: "Clients connectés",
        blockLoggedInLabel: "Rediriger les clients sans l’étiquette approuvée",
        blockLoggedInHelp: "Nécessite la redirection du paiement invité.",
        popupMessageLabel: "Message de la fenêtre",
        popupMessageHelp: "Affiché avant la redirection.",
        approvalPopupHeading: "Fenêtre d’approbation du paiement",
        approvalPopupHelp:
            "Affichée sur la vitrine avant le paiement lorsque les extensions d’application de thème peuvent intercepter.",
        showApprovalPopupLabel: "Activer la fenêtre d’approbation",
        showApprovalPopupHelp:
            "Si désactivé, les clients sont redirigés sans fenêtre. Les libellés sont conservés.",
        approvalPopupTitleLabel: "Titre de la fenêtre",
        approvalPopupPendingLabel: "Message d’approbation en attente",
        approvalPopupPendingHelp:
            "Affiché aux clients connectés dont l’inscription est en attente.",
        approvalPopupRegisterLabel: "Libellé du bouton S’inscrire",
        approvalPopupSignInLabel: "Libellé du bouton Se connecter",
        previewPopupButtonLabel: "Aperçu",
        previewPopupCloseLabel: "Fermer",
        previewPopupDisclaimer:
            "Aperçu Admin uniquement. S’inscrire ouvre votre page d’inscription ; Se connecter utilise l’authentification Shopify.",
        registrationPageHeading: "Page d’inscription",
        registrationPageSectionHelp:
            "Page de destination pour l’inscription et les redirections de paiement.",
        registrationPageWarningHeading: "Page d’inscription indisponible",
        registrationPageStatusPublished: "Publiée",
        registrationPageStatusUnpublished: "Non publiée",
        registrationPageStatusMissing: "Manquante",
        registrationPageStatusCustom: "URL personnalisée",
        registrationPageStatusUnknown: "Inconnu",
        viewRegistrationPageLabel: "Voir la page d’inscription",
        checkoutExperienceHeading: "Expérience de paiement",
        checkoutExperienceHelp:
            "Comment les acheteurs non autorisés sont traités sur la vitrine. La validation native du panier et du paiement reste l’autorité côté serveur.",
        checkoutExperienceLabel: "Lorsque le paiement est bloqué",
        experiencePopupLabel: "Afficher la fenêtre d’approbation",
        experiencePopupHelp:
            "Recommandé. Fenêtre à double CTA avant le paiement lorsque les extensions d’application de thème peuvent intercepter.",
        experienceRedirectLabel: "Rediriger vers la page d’inscription",
        experienceRedirectHelp:
            "Envoyer les acheteurs non autorisés directement vers votre page d’inscription.",
        experienceNativeLabel: "Message natif Shopify uniquement",
        experienceNativeHelp:
            "Pas de fenêtre ni de redirection sur la vitrine. La validation native du paiement affiche le message Shopify.",
        experienceRecommendedBadge: "Recommandé",
        experienceLegacyBannerHeading: "Protection vitrine uniquement",
        experienceLegacyBannerBody:
            "La protection native du paiement est désactivée. Ce mode intercepte toujours sur la vitrine. Activez la protection Tag ou Strict B2B pour un blocage autoritatif côté serveur.",
        experienceNativeInactiveBannerHeading: "Protection native non confirmée comme active",
        experienceNativeInactiveBannerBody:
            "La protection du paiement est configurée mais non confirmée comme active à distance. L’expérience vitrine s’applique toujours ; corrigez la synchronisation sous Protection du paiement si nécessaire.",
        defaultLoggedInBlockedMessage:
            "Veuillez remplir le formulaire d’inscription après votre commande.",
        priceVisibilityHeading: "Visibilité des prix",
        priceVisibilityHelp:
            "Masquez les prix de la vitrine tant qu’un acheteur ne répond pas à la règle d’accès sélectionnée. Désactivé par défaut.",
        priceVisibilitySecurityHeading: "Le masquage vitrine n’est pas un tarif confidentiel",
        priceVisibilitySecurityNotice:
            "Cela masque les prix uniquement sur la vitrine. Les données produit Shopify publiques peuvent encore exposer les prix catalogue. Un tarif B2B confidentiel nécessite les catalogues ou listes de prix Shopify.",
        priceRestrictionEnableLabel: "Activer la restriction des prix",
        priceRestrictionEnableHelp:
            "Si désactivé, les thèmes affichent les prix normalement. La protection du paiement existante reste inchangée.",
        priceVisibilityWhoCanSeeLabel: "Qui peut voir les prix ?",
        priceVisibilityLoggedIn: "Tous les clients connectés",
        priceVisibilityShopifyB2b: "Clients B2B Shopify",
        priceVisibilityApprovefyApproved: "Clients approuvés Approvefy uniquement",
        priceHidePurchaseLabel: "Masquer les boutons d’achat pour les clients restreints",
        priceHidePurchaseHelp:
            "Les achats directs dépendent encore de la Protection du paiement.",
        priceLoginButtonTextLabel: "Message de connexion invité",
        priceRegisterButtonTextLabel: "Message d’inscription requise",
        pricePendingMessageLabel: "Message d’approbation en attente",
        priceRejectedMessageLabel: "Message de compte refusé",
        priceB2bMessageLabel: "Message d’accès B2B requis",
        priceUnavailableMessageLabel: "Message de prix indisponible",
        priceResetMessagesLabel: "Rétablir les messages par défaut",
        priceVisibilityThemeNotice:
            "Le masquage des prix utilise des hôtes de prix de thème partagés et vos sélecteurs personnalisés. Dawn, Horizon et Trade sont vérifiés d’après le nom du thème publié. Les autres thèmes restent Partiel tant que la couverture n’est pas confirmée.",
        priceVisibilityCheckoutNotice:
            "Gardez la Protection du paiement activée si les clients restreints doivent aussi être bloqués au paiement.",
        priceThemeCompatHeading: "Compatibilité du thème",
        priceThemeCompatHelp:
            "Le statut repose sur le nom du thème publié. Confirmez la couverture sur le thème en ligne avant de compter sur le masquage des prix.",
        priceThemeStatusVerified: "Pris en charge",
        priceThemeStatusPartial: "Partiel",
        priceThemeStatusUnsupported: "Non pris en charge",
        priceThemeNameLabel: "Thème publié",
        priceThemeNameUnknown: "Le nom du thème publié n’est pas encore disponible.",
        priceCustomPriceSelectorsLabel: "Sélecteurs de prix personnalisés",
        priceCustomCardSelectorsLabel: "Sélecteurs de cartes produit personnalisés",
        priceCustomPurchaseSelectorsLabel: "Sélecteurs de boutons d’achat personnalisés",
        priceCustomSelectorsHelp:
            "Sélecteurs CSS facultatifs, séparés par des virgules. Laissez vide pour utiliser l’adaptateur intégré.",
        priceCustomizeMessagesHeading: "Personnaliser les messages",
        priceAdvancedThemeHeading: "Paramètres de thème avancés",
    },
    de: {
        storeSettingCardTitle: "Shop-Einstellungen",
        guestCheckoutHeading: "Gast-Checkout",
        guestCheckoutSectionHelp:
            "Leiten Sie nicht autorisierte Käufer vom Checkout und „Sofort kaufen“ weg.",
        redirectGuestsLabel: "Gäste vom Checkout und „Sofort kaufen“ wegleiten",
        redirectGuestsHelp: "App-Einbettung (oder Registrierungsformular-Block) im Theme aktivieren.",
        accountIconRedirectDestinationWarning:
            "Ihre Registrierungsseite fehlt oder ist unveröffentlicht. Die Konto-Symbol-Umleitung bleibt bei der nativen Shopify-Navigation, bis die Seite verfügbar ist. Der Veröffentlichungsstatus ist unabhängig von dieser Einstellung.",
        nativeAccountMenuHeading: "Natives Shopify-Kontomenü",
        nativeAccountMenuHelp:
            "Horizon, Hyper und andere Themes mit Shopifys Kontokomponente zeigen Links aus einem Online-Store-Menü (meist customer-account-main-menu). Fügen Sie Ihre veröffentlichte Approvefy-Registrierungsseite zu diesem Menü hinzu, statt das native Blatt zu ersetzen.",
        nativeAccountMenuSignedInNote:
            "Shopify steuert das Layout des nativen Blatts. Gemeinsame Menülinks können auch für angemeldete Kunden erscheinen.",
        nativeAccountMenuSelectLabel: "Kundenkontomenü",
        nativeAccountMenuRefreshLabel: "Menüstatus aktualisieren",
        nativeAccountMenuAddRegisterLabel: "Registrieren-Link zum Menü hinzufügen",
        nativeAccountMenuConfirmHeading: "Kundenkontomenü aktualisieren?",
        nativeAccountMenuConfirmBody:
            "Approvefy fügt einen Registrieren-Eintrag zu Ihrer veröffentlichten Registrierungsseite hinzu. Bestehende Einträge, IDs, Reihenfolge, verschachtelte Links, Bestellungen und Profil bleiben erhalten. Duplikate werden übersprungen.",
        nativeAccountMenuConfirmAction: "Bestätigen und Registrieren hinzufügen",
        nativeAccountMenuCancelLabel: "Abbrechen",
        nativeAccountMenuScopesHeading: "Navigationsberechtigungen erforderlich",
        nativeAccountMenuManualHeading: "Manuelle Einrichtung",
        nativeAccountMenuStatusPresent: "Registrieren-Link ist in diesem Menü",
        nativeAccountMenuStatusMissing: "Registrieren-Link fehlt noch in diesem Menü",
        nativeAccountMenuRemoveRegisterLabel: "Registrieren-Link aus dem Menü entfernen",
        nativeAccountMenuRemoveConfirmHeading: "Registrieren aus dem Kundenkontomenü entfernen?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy entfernt nur Menüeinträge, die auf Ihre Registrierungsseite zeigen. Bestellungen, Profil und alle anderen Links bleiben. Das Wechseln des Kundenkonto-Erlebnisses entfernt Navigationslinks nicht automatisch.",
        nativeAccountMenuRemoveConfirmAction: "Bestätigen und Registrieren entfernen",
        customerLoginHeading: "Kundenanmeldung",
        customerLoginSectionHelp: "Kontotyp und Ziel der Käufer nach der Anmeldung.",
        postLoginRedirectLabel: "Nach der Anmeldung Kunden senden an",
        postLoginRedirectHelp:
            "Nur Shop-Pfad, z. B. / oder /pages/customer-registration. Unabhängig von Weiterleitungen des Konto-Symbols.",
        customerAccountHeading: "Kundenkonto-Links",
        customerAccountSectionHelp:
            "Weiterleitung des Konto-Symbols und Anmelde-Tabs des Registrierungsformulars.",
        showAuthTabsLabel: "Anmelden- / Registrieren-Tabs auf dem Formular anzeigen",
        showAuthTabsHelp:
            "Wenn aktiv, sehen Gäste einen Anmelden-/Registrieren-Schalter über dem Formular. Deaktivieren, um nur das Registrierungsformular anzuzeigen.",
        redirectUrlLabel: "URL der Registrierungsformular-Seite",
        redirectUrlPlaceholder: "/pages/contact oder https://…",
        redirectUrlHelp: "Wohin Gäste geschickt werden, wenn sie blockiert sind.",
        loggedInCustomersHeading: "Angemeldete Kunden",
        blockLoggedInLabel: "Kunden ohne Freigabe-Tag weiterleiten",
        blockLoggedInHelp: "Erfordert die Gast-Checkout-Weiterleitung.",
        popupMessageLabel: "Popup-Nachricht",
        popupMessageHelp: "Wird vor der Weiterleitung angezeigt.",
        approvalPopupHeading: "Checkout-Freigabe-Popup",
        approvalPopupHelp:
            "Wird im Shop vor dem Checkout angezeigt, wo Theme-App-Erweiterungen eingreifen können.",
        showApprovalPopupLabel: "Freigabe-Popup aktivieren",
        showApprovalPopupHelp:
            "Wenn aus, werden Kunden ohne Popup weitergeleitet. Beschriftungen bleiben erhalten.",
        approvalPopupTitleLabel: "Popup-Titel",
        approvalPopupPendingLabel: "Nachricht bei ausstehender Freigabe",
        approvalPopupPendingHelp:
            "Wird angemeldeten Kunden mit ausstehender Registrierung angezeigt.",
        approvalPopupRegisterLabel: "Beschriftung der Schaltfläche Registrieren",
        approvalPopupSignInLabel: "Beschriftung der Schaltfläche Anmelden",
        previewPopupButtonLabel: "Vorschau",
        previewPopupCloseLabel: "Schließen",
        previewPopupDisclaimer:
            "Nur Admin-Vorschau. Registrieren öffnet Ihre Registrierungsseite; Anmelden nutzt die Shopify-Authentifizierung.",
        registrationPageHeading: "Registrierungsseite",
        registrationPageSectionHelp:
            "Zielseite für Registrierung und Checkout-Weiterleitungen.",
        registrationPageWarningHeading: "Registrierungsseite nicht verfügbar",
        registrationPageStatusPublished: "Veröffentlicht",
        registrationPageStatusUnpublished: "Unveröffentlicht",
        registrationPageStatusMissing: "Fehlt",
        registrationPageStatusCustom: "Benutzerdefinierte URL",
        registrationPageStatusUnknown: "Unbekannt",
        viewRegistrationPageLabel: "Registrierungsseite anzeigen",
        checkoutExperienceHeading: "Checkout-Erlebnis",
        checkoutExperienceHelp:
            "Wie nicht autorisierte Käufer im Shop behandelt werden. Die native Warenkorb- und Checkout-Validierung bleibt die serverseitige Autorität.",
        checkoutExperienceLabel: "Wenn der Checkout blockiert ist",
        experiencePopupLabel: "Freigabe-Popup anzeigen",
        experiencePopupHelp:
            "Empfohlen. Dual-CTA-Popup vor dem Checkout, wo Theme-App-Erweiterungen eingreifen können.",
        experienceRedirectLabel: "Zur Registrierungsseite weiterleiten",
        experienceRedirectHelp:
            "Nicht autorisierte Käufer direkt zu Ihrer Registrierungsseite senden.",
        experienceNativeLabel: "Nur native Shopify-Nachricht",
        experienceNativeHelp:
            "Kein Shop-Popup und keine Weiterleitung. Die native Checkout-Validierung zeigt die Shopify-Nachricht.",
        experienceRecommendedBadge: "Empfohlen",
        experienceLegacyBannerHeading: "Nur Shop-Schutz",
        experienceLegacyBannerBody:
            "Der native Checkout-Schutz ist aus. Dieser Modus greift weiterhin im Shop ein. Aktivieren Sie Tag- oder Strict-B2B-Schutz für autoritatives serverseitiges Blockieren.",
        experienceNativeInactiveBannerHeading: "Nativer Schutz nicht als aktiv bestätigt",
        experienceNativeInactiveBannerBody:
            "Der Checkout-Schutz ist konfiguriert, aber remote nicht als aktiv bestätigt. Das Shop-Erlebnis gilt weiterhin; beheben Sie die Synchronisierung unter Checkout-Schutz bei Bedarf.",
        defaultLoggedInBlockedMessage:
            "Bitte füllen Sie nach Ihrer Bestellung das Registrierungsformular aus.",
        priceVisibilityHeading: "Preissichtbarkeit",
        priceVisibilityHelp:
            "Shop-Preise ausblenden, bis ein Käufer die gewählte Zugangsregel erfüllt. Standardmäßig deaktiviert.",
        priceVisibilitySecurityHeading: "Ausblenden im Shop ist keine vertrauliche Preisgestaltung",
        priceVisibilitySecurityNotice:
            "Dies blendet Preise nur im Shop aus. Öffentliche Shopify-Produktdaten können Katalogpreise weiterhin offenlegen. Vertrauliche B2B-Preise erfordern Shopify-Kataloge oder Preislisten.",
        priceRestrictionEnableLabel: "Preisbeschränkung aktivieren",
        priceRestrictionEnableHelp:
            "Wenn deaktiviert, zeigen Themes Preise normal an. Bestehender Checkout-Schutz bleibt unverändert.",
        priceVisibilityWhoCanSeeLabel: "Wer kann Preise sehen?",
        priceVisibilityLoggedIn: "Alle angemeldeten Kunden",
        priceVisibilityShopifyB2b: "Shopify-B2B-Kunden",
        priceVisibilityApprovefyApproved: "Nur von Approvefy genehmigte Kunden",
        priceHidePurchaseLabel: "Kaufschaltflächen für eingeschränkte Kunden ausblenden",
        priceHidePurchaseHelp:
            "Direkte Käufe hängen weiterhin vom Checkout-Schutz ab.",
        priceLoginButtonTextLabel: "Anmeldenachricht für Gäste",
        priceRegisterButtonTextLabel: "Nachricht bei erforderlicher Registrierung",
        pricePendingMessageLabel: "Nachricht bei ausstehender Genehmigung",
        priceRejectedMessageLabel: "Nachricht bei abgelehntem Konto",
        priceB2bMessageLabel: "Nachricht bei erforderlichem B2B-Zugang",
        priceUnavailableMessageLabel: "Nachricht bei nicht verfügbarem Preis",
        priceResetMessagesLabel: "Nachrichten auf Standard zurücksetzen",
        priceVisibilityThemeNotice:
            "Das Ausblenden von Preisen nutzt gemeinsame Theme-Preis-Hosts und Ihre eigenen Selektoren. Dawn, Horizon und Trade gelten anhand des veröffentlichten Theme-Namens als verifiziert. Andere Themes bleiben Teilweise, bis die Abdeckung bestätigt ist.",
        priceVisibilityCheckoutNotice:
            "Lassen Sie den Checkout-Schutz aktiv, wenn eingeschränkte Kunden auch an der Kasse blockiert werden sollen.",
        priceThemeCompatHeading: "Theme-Kompatibilität",
        priceThemeCompatHelp:
            "Der Status basiert auf dem Namen des veröffentlichten Themes. Prüfen Sie die Abdeckung im Live-Theme, bevor Sie sich auf das Ausblenden verlassen.",
        priceThemeStatusVerified: "Unterstützt",
        priceThemeStatusPartial: "Teilweise",
        priceThemeStatusUnsupported: "Nicht unterstützt",
        priceThemeNameLabel: "Veröffentlichtes Theme",
        priceThemeNameUnknown: "Der Name des veröffentlichten Themes ist noch nicht verfügbar.",
        priceCustomPriceSelectorsLabel: "Benutzerdefinierte Preis-Selektoren",
        priceCustomCardSelectorsLabel: "Benutzerdefinierte Produktkarten-Selektoren",
        priceCustomPurchaseSelectorsLabel: "Benutzerdefinierte Kaufbutton-Selektoren",
        priceCustomSelectorsHelp:
            "Optionale kommagetrennte CSS-Selektoren. Leer lassen, um den integrierten Adapter zu verwenden.",
        priceCustomizeMessagesHeading: "Nachrichten anpassen",
        priceAdvancedThemeHeading: "Erweiterte Theme-Einstellungen",
    },
    es: {
        storeSettingCardTitle: "Configuración de la tienda",
        guestCheckoutHeading: "Pago como invitado",
        guestCheckoutSectionHelp:
            "Redirige a los compradores no autorizados fuera del pago y de Comprar ahora.",
        redirectGuestsLabel: "Redirigir invitados fuera del pago y de Comprar ahora",
        redirectGuestsHelp: "Activa la incrustación de la app (o el bloque Formulario de registro) en tu tema.",
        accountIconRedirectDestinationWarning:
            "Tu página de registro falta o no está publicada. La redirección del icono de cuenta mantiene la navegación nativa de Shopify hasta que la página esté disponible. El estado de publicación es independiente de este ajuste.",
        nativeAccountMenuHeading: "Menú de cuenta nativo de Shopify",
        nativeAccountMenuHelp:
            "Horizon, Hyper y otros temas con el componente de cuenta de Shopify muestran enlaces de un menú de la tienda online (normalmente customer-account-main-menu). Añade tu página de registro Approvefy publicada a ese menú en lugar de sustituir la hoja nativa.",
        nativeAccountMenuSignedInNote:
            "Shopify controla el diseño de la hoja nativa. Los enlaces compartidos del menú también pueden aparecer para clientes conectados.",
        nativeAccountMenuSelectLabel: "Menú de cuenta de cliente",
        nativeAccountMenuRefreshLabel: "Actualizar estado del menú",
        nativeAccountMenuAddRegisterLabel: "Añadir enlace Registrarse al menú",
        nativeAccountMenuConfirmHeading: "¿Actualizar el menú de cuenta de cliente?",
        nativeAccountMenuConfirmBody:
            "Approvefy añadirá un elemento Registrarse hacia tu página de registro publicada. Se conservan elementos, IDs, orden, enlaces anidados, Pedidos y Perfil. Se omiten duplicados.",
        nativeAccountMenuConfirmAction: "Confirmar y añadir Registrarse",
        nativeAccountMenuCancelLabel: "Cancelar",
        nativeAccountMenuScopesHeading: "Permisos de navegación requeridos",
        nativeAccountMenuManualHeading: "Configuración manual",
        nativeAccountMenuStatusPresent: "El enlace Registrarse está en este menú",
        nativeAccountMenuStatusMissing: "El enlace Registrarse aún no está en este menú",
        nativeAccountMenuRemoveRegisterLabel: "Quitar enlace Registrarse del menú",
        nativeAccountMenuRemoveConfirmHeading: "¿Quitar Registrarse del menú de cuenta de cliente?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy quitará solo los elementos que apunten a tu página de registro. Pedidos, Perfil y el resto de enlaces permanecen. Cambiar la experiencia de cuenta no quita automáticamente los enlaces de navegación.",
        nativeAccountMenuRemoveConfirmAction: "Confirmar y quitar Registrarse",
        customerLoginHeading: "Inicio de sesión del cliente",
        customerLoginSectionHelp: "Tipo de cuenta y destino de los compradores tras iniciar sesión.",
        postLoginRedirectLabel: "Tras iniciar sesión, enviar a los clientes a",
        postLoginRedirectHelp:
            "Solo ruta de la tienda, p. ej. / o /pages/customer-registration. Independiente de las redirecciones del icono de cuenta.",
        customerAccountHeading: "Enlaces de cuenta de cliente",
        customerAccountSectionHelp:
            "Redirección del icono de cuenta y pestañas de inicio de sesión del formulario de registro.",
        showAuthTabsLabel: "Mostrar pestañas Iniciar sesión / Registrarse en el formulario",
        showAuthTabsHelp:
            "Si está activado, los invitados ven un interruptor Iniciar sesión / Registrarse encima del formulario. Desactívelo para mostrar solo el formulario de registro.",
        redirectUrlLabel: "URL de la página del formulario de registro",
        redirectUrlPlaceholder: "/pages/contact o https://…",
        redirectUrlHelp: "A dónde se envía a los invitados cuando se bloquean.",
        loggedInCustomersHeading: "Clientes con sesión iniciada",
        blockLoggedInLabel: "Redirigir clientes sin la etiqueta aprobada",
        blockLoggedInHelp: "Requiere la redirección del pago como invitado.",
        popupMessageLabel: "Mensaje emergente",
        popupMessageHelp: "Se muestra antes de la redirección.",
        approvalPopupHeading: "Ventana emergente de aprobación del pago",
        approvalPopupHelp:
            "Se muestra en la tienda antes del pago donde las extensiones de la app del tema pueden interceptar.",
        showApprovalPopupLabel: "Activar ventana emergente de aprobación",
        showApprovalPopupHelp:
            "Si está desactivada, los clientes se redirigen sin ventana. Se conservan las etiquetas.",
        approvalPopupTitleLabel: "Título de la ventana",
        approvalPopupPendingLabel: "Mensaje de aprobación pendiente",
        approvalPopupPendingHelp:
            "Se muestra a clientes con sesión iniciada y registro pendiente.",
        approvalPopupRegisterLabel: "Etiqueta del botón Registrarse",
        approvalPopupSignInLabel: "Etiqueta del botón Iniciar sesión",
        previewPopupButtonLabel: "Vista previa",
        previewPopupCloseLabel: "Cerrar",
        previewPopupDisclaimer:
            "Vista previa solo del administrador. Registrarse abre su página de registro; Iniciar sesión usa la autenticación de Shopify.",
        registrationPageHeading: "Página de registro",
        registrationPageSectionHelp:
            "Página de destino para el registro y las redirecciones del pago.",
        registrationPageWarningHeading: "Página de registro no disponible",
        registrationPageStatusPublished: "Publicada",
        registrationPageStatusUnpublished: "No publicada",
        registrationPageStatusMissing: "Ausente",
        registrationPageStatusCustom: "URL personalizada",
        registrationPageStatusUnknown: "Desconocido",
        viewRegistrationPageLabel: "Ver página de registro",
        checkoutExperienceHeading: "Experiencia de pago",
        checkoutExperienceHelp:
            "Cómo se tratan los compradores no autorizados en la tienda. La validación nativa del carrito y del pago sigue siendo la autoridad del servidor.",
        checkoutExperienceLabel: "Cuando el pago está bloqueado",
        experiencePopupLabel: "Mostrar ventana emergente de aprobación",
        experiencePopupHelp:
            "Recomendado. Ventana de doble CTA antes del pago donde las extensiones de la app del tema pueden interceptar.",
        experienceRedirectLabel: "Redirigir a la página de registro",
        experienceRedirectHelp:
            "Enviar a los compradores no autorizados directamente a su página de registro.",
        experienceNativeLabel: "Solo mensaje nativo de Shopify",
        experienceNativeHelp:
            "Sin ventana ni redirección en la tienda. La validación nativa del pago muestra el mensaje de Shopify.",
        experienceRecommendedBadge: "Recomendado",
        experienceLegacyBannerHeading: "Protección solo en la tienda",
        experienceLegacyBannerBody:
            "La protección nativa del pago está desactivada. Este modo sigue interceptando en la tienda. Active la protección Tag o Strict B2B para un bloqueo autoritativo del lado del servidor.",
        experienceNativeInactiveBannerHeading: "Protección nativa no verificada como activa",
        experienceNativeInactiveBannerBody:
            "La protección del pago está configurada pero no confirmada como activa de forma remota. La experiencia de la tienda sigue aplicando; corrija la sincronización en Protección del pago si es necesario.",
        defaultLoggedInBlockedMessage:
            "Complete el formulario de registro después de realizar su pedido.",
        priceVisibilityHeading: "Visibilidad de precios",
        priceVisibilityHelp:
            "Oculte los precios de la tienda hasta que el comprador cumpla la regla de acceso seleccionada. Desactivado de forma predeterminada.",
        priceVisibilitySecurityHeading: "Ocultar en la tienda no es un precio confidencial",
        priceVisibilitySecurityNotice:
            "Esto oculta precios solo en la tienda. Los datos públicos de productos de Shopify pueden seguir exponiendo precios de catálogo. Los precios B2B confidenciales requieren catálogos o listas de precios de Shopify.",
        priceRestrictionEnableLabel: "Activar restricción de precios",
        priceRestrictionEnableHelp:
            "Si está desactivado, los temas muestran los precios con normalidad. La protección de pago existente no cambia.",
        priceVisibilityWhoCanSeeLabel: "¿Quién puede ver los precios?",
        priceVisibilityLoggedIn: "Todos los clientes con sesión iniciada",
        priceVisibilityShopifyB2b: "Clientes B2B de Shopify",
        priceVisibilityApprovefyApproved: "Solo clientes aprobados por Approvefy",
        priceHidePurchaseLabel: "Ocultar botones de compra para clientes restringidos",
        priceHidePurchaseHelp:
            "Las compras directas siguen dependiendo de Protección del pago.",
        priceLoginButtonTextLabel: "Mensaje de inicio de sesión para invitados",
        priceRegisterButtonTextLabel: "Mensaje de registro obligatorio",
        pricePendingMessageLabel: "Mensaje de aprobación pendiente",
        priceRejectedMessageLabel: "Mensaje de cuenta rechazada",
        priceB2bMessageLabel: "Mensaje de acceso B2B requerido",
        priceUnavailableMessageLabel: "Mensaje de precio no disponible",
        priceResetMessagesLabel: "Restablecer mensajes predeterminados",
        priceVisibilityThemeNotice:
            "La ocultación de precios usa hosts de precio compartidos del tema y sus selectores personalizados. Dawn, Horizon y Trade se verifican por el nombre del tema publicado. Otros temas permanecen Parcial hasta confirmar la cobertura.",
        priceVisibilityCheckoutNotice:
            "Mantenga activada la Protección del pago si los clientes restringidos también deben quedar bloqueados en el pago.",
        priceThemeCompatHeading: "Compatibilidad del tema",
        priceThemeCompatHelp:
            "El estado se basa en el nombre del tema publicado. Confirme la cobertura en el tema en vivo antes de depender del ocultamiento de precios.",
        priceThemeStatusVerified: "Compatible",
        priceThemeStatusPartial: "Parcial",
        priceThemeStatusUnsupported: "No compatible",
        priceThemeNameLabel: "Tema publicado",
        priceThemeNameUnknown: "El nombre del tema publicado aún no está disponible.",
        priceCustomPriceSelectorsLabel: "Selectores de precio personalizados",
        priceCustomCardSelectorsLabel: "Selectores de tarjeta de producto personalizados",
        priceCustomPurchaseSelectorsLabel: "Selectores de botón de compra personalizados",
        priceCustomSelectorsHelp:
            "Selectores CSS opcionales separados por comas. Déjelo en blanco para usar el adaptador integrado.",
        priceCustomizeMessagesHeading: "Personalizar mensajes",
        priceAdvancedThemeHeading: "Ajustes avanzados del tema",
    },
    it: {
        storeSettingCardTitle: "Impostazioni negozio",
        guestCheckoutHeading: "Checkout ospite",
        guestCheckoutSectionHelp:
            "Reindirizza gli acquirenti non autorizzati lontano dal checkout e da Compra ora.",
        redirectGuestsLabel: "Reindirizza gli ospiti lontano dal checkout e da Compra ora",
        redirectGuestsHelp: "Abilita l’embed dell’app (o il blocco Modulo di registrazione) nel tema.",
        accountIconRedirectDestinationWarning:
            "La pagina di registrazione manca o non è pubblicata. Il reindirizzamento dell’icona account mantiene la navigazione nativa Shopify finché la pagina non è disponibile. Lo stato di pubblicazione è indipendente da questa impostazione.",
        nativeAccountMenuHeading: "Menu account nativo Shopify",
        nativeAccountMenuHelp:
            "Horizon, Hyper e altri temi con il componente account Shopify mostrano i link di un menu del negozio online (di solito customer-account-main-menu). Aggiungi la pagina di registrazione Approvefy pubblicata a quel menu invece di sostituire il foglio nativo.",
        nativeAccountMenuSignedInNote:
            "Shopify controlla il layout del foglio nativo. I link condivisi del menu possono comparire anche per i clienti connessi.",
        nativeAccountMenuSelectLabel: "Menu account cliente",
        nativeAccountMenuRefreshLabel: "Aggiorna stato menu",
        nativeAccountMenuAddRegisterLabel: "Aggiungi link Registrati al menu",
        nativeAccountMenuConfirmHeading: "Aggiornare il menu account cliente?",
        nativeAccountMenuConfirmBody:
            "Approvefy aggiungerà una voce Registrati verso la pagina di registrazione pubblicata. Elementi esistenti, ID, ordine, link nidificati, Ordini e Profilo restano. I duplicati vengono saltati.",
        nativeAccountMenuConfirmAction: "Conferma e aggiungi Registrati",
        nativeAccountMenuCancelLabel: "Annulla",
        nativeAccountMenuScopesHeading: "Autorizzazioni di navigazione richieste",
        nativeAccountMenuManualHeading: "Configurazione manuale",
        nativeAccountMenuStatusPresent: "Il link Registrati è in questo menu",
        nativeAccountMenuStatusMissing: "Il link Registrati non è ancora in questo menu",
        nativeAccountMenuRemoveRegisterLabel: "Rimuovi link Registrati dal menu",
        nativeAccountMenuRemoveConfirmHeading: "Rimuovere Registrati dal menu account cliente?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy rimuoverà solo le voci che puntano alla pagina di registrazione. Ordini, Profilo e gli altri link restano. Cambiare l’esperienza account non rimuove automaticamente i link di navigazione.",
        nativeAccountMenuRemoveConfirmAction: "Conferma e rimuovi Registrati",
        customerLoginHeading: "Accesso cliente",
        customerLoginSectionHelp: "Tipo di account e destinazione degli acquirenti dopo l’accesso.",
        postLoginRedirectLabel: "Dopo l’accesso, invia i clienti a",
        postLoginRedirectHelp:
            "Solo percorso del negozio, ad es. / o /pages/customer-registration. Indipendente dai reindirizzamenti dell’icona account.",
        customerAccountHeading: "Link account cliente",
        customerAccountSectionHelp:
            "Reindirizzamento dell’icona account e schede di accesso del modulo di registrazione.",
        showAuthTabsLabel: "Mostra le schede Accedi / Iscriviti sul modulo",
        showAuthTabsHelp:
            "Se attivo, gli ospiti vedono un interruttore Accedi / Iscriviti sopra il modulo. Disattiva per mostrare solo il modulo di registrazione.",
        redirectUrlLabel: "URL pagina modulo di registrazione",
        redirectUrlPlaceholder: "/pages/contact o https://…",
        redirectUrlHelp: "Dove vengono inviati gli ospiti quando vengono bloccati.",
        loggedInCustomersHeading: "Clienti connessi",
        blockLoggedInLabel: "Reindirizza i clienti senza il tag approvato",
        blockLoggedInHelp: "Richiede il reindirizzamento del checkout ospite.",
        popupMessageLabel: "Messaggio popup",
        popupMessageHelp: "Mostrato prima del reindirizzamento.",
        approvalPopupHeading: "Popup di approvazione del checkout",
        approvalPopupHelp:
            "Mostrato sul negozio prima del checkout dove le estensioni dell’app del tema possono intercettare.",
        showApprovalPopupLabel: "Abilita popup di approvazione",
        showApprovalPopupHelp:
            "Se disattivato, i clienti vengono reindirizzati senza popup. Le etichette vengono conservate.",
        approvalPopupTitleLabel: "Titolo del popup",
        approvalPopupPendingLabel: "Messaggio di approvazione in sospeso",
        approvalPopupPendingHelp:
            "Mostrato ai clienti connessi con una registrazione in sospeso.",
        approvalPopupRegisterLabel: "Etichetta del pulsante Registrati",
        approvalPopupSignInLabel: "Etichetta del pulsante Accedi",
        previewPopupButtonLabel: "Anteprima",
        previewPopupCloseLabel: "Chiudi",
        previewPopupDisclaimer:
            "Solo anteprima Admin. Registrati apre la pagina di registrazione; Accedi usa l’autenticazione Shopify.",
        registrationPageHeading: "Pagina di registrazione",
        registrationPageSectionHelp:
            "Pagina di destinazione per registrazione e reindirizzamenti del checkout.",
        registrationPageWarningHeading: "Pagina di registrazione non disponibile",
        registrationPageStatusPublished: "Pubblicata",
        registrationPageStatusUnpublished: "Non pubblicata",
        registrationPageStatusMissing: "Mancante",
        registrationPageStatusCustom: "URL personalizzato",
        registrationPageStatusUnknown: "Sconosciuto",
        viewRegistrationPageLabel: "Visualizza pagina di registrazione",
        checkoutExperienceHeading: "Esperienza di checkout",
        checkoutExperienceHelp:
            "Come vengono gestiti gli acquirenti non autorizzati sul negozio. La convalida nativa di carrello e checkout resta l’autorità lato server.",
        checkoutExperienceLabel: "Quando il checkout è bloccato",
        experiencePopupLabel: "Mostra popup di approvazione",
        experiencePopupHelp:
            "Consigliato. Popup a doppia CTA prima del checkout dove le estensioni dell’app del tema possono intercettare.",
        experienceRedirectLabel: "Reindirizza alla pagina di registrazione",
        experienceRedirectHelp:
            "Invia gli acquirenti non autorizzati direttamente alla pagina di registrazione.",
        experienceNativeLabel: "Solo messaggio nativo Shopify",
        experienceNativeHelp:
            "Nessun popup o reindirizzamento sul negozio. La convalida nativa del checkout mostra il messaggio Shopify.",
        experienceRecommendedBadge: "Consigliato",
        experienceLegacyBannerHeading: "Protezione solo sul negozio",
        experienceLegacyBannerBody:
            "La protezione nativa del checkout è disattivata. Questa modalità intercetta comunque sul negozio. Abilita la protezione Tag o Strict B2B per un blocco autorevole lato server.",
        experienceNativeInactiveBannerHeading: "Protezione nativa non verificata come attiva",
        experienceNativeInactiveBannerBody:
            "La protezione del checkout è configurata ma non confermata attiva da remoto. L’esperienza del negozio si applica comunque; correggi la sincronizzazione in Protezione checkout se necessario.",
        defaultLoggedInBlockedMessage:
            "Completa il modulo di registrazione dopo il tuo ordine.",
        priceVisibilityHeading: "Visibilità dei prezzi",
        priceVisibilityHelp:
            "Nascondi i prezzi del negozio finché l’acquirente non soddisfa la regola di accesso selezionata. Disattivato per impostazione predefinita.",
        priceVisibilitySecurityHeading: "Nascondere i prezzi nel negozio non è un prezzo riservato",
        priceVisibilitySecurityNotice:
            "Questo nasconde i prezzi solo nel negozio. I dati prodotto pubblici di Shopify possono comunque esporre i prezzi di catalogo. I prezzi B2B riservati richiedono cataloghi o listini Shopify.",
        priceRestrictionEnableLabel: "Attiva restrizione prezzi",
        priceRestrictionEnableHelp:
            "Se disattivata, i temi mostrano i prezzi normalmente. La protezione checkout esistente resta invariata.",
        priceVisibilityWhoCanSeeLabel: "Chi può vedere i prezzi?",
        priceVisibilityLoggedIn: "Tutti i clienti connessi",
        priceVisibilityShopifyB2b: "Clienti B2B Shopify",
        priceVisibilityApprovefyApproved: "Solo clienti approvati da Approvefy",
        priceHidePurchaseLabel: "Nascondi i pulsanti di acquisto per i clienti con restrizioni",
        priceHidePurchaseHelp:
            "Gli acquisti diretti dipendono ancora da Protezione checkout.",
        priceLoginButtonTextLabel: "Messaggio di accesso per gli ospiti",
        priceRegisterButtonTextLabel: "Messaggio di registrazione richiesta",
        pricePendingMessageLabel: "Messaggio di approvazione in sospeso",
        priceRejectedMessageLabel: "Messaggio di account rifiutato",
        priceB2bMessageLabel: "Messaggio di accesso B2B richiesto",
        priceUnavailableMessageLabel: "Messaggio di prezzo non disponibile",
        priceResetMessagesLabel: "Ripristina i messaggi predefiniti",
        priceVisibilityThemeNotice:
            "Il nascondimento dei prezzi usa host prezzo condivisi del tema e i selettori personalizzati. Dawn, Horizon e Trade sono verificati dal nome del tema pubblicato. Gli altri temi restano Parziale finché la copertura non è confermata.",
        priceVisibilityCheckoutNotice:
            "Mantieni attiva Protezione checkout se i clienti con restrizioni devono anche essere bloccati al pagamento.",
        priceThemeCompatHeading: "Compatibilità del tema",
        priceThemeCompatHelp:
            "Lo stato si basa sul nome del tema pubblicato. Conferma la copertura sul tema live prima di affidarti al mascheramento dei prezzi.",
        priceThemeStatusVerified: "Supportato",
        priceThemeStatusPartial: "Parziale",
        priceThemeStatusUnsupported: "Non supportato",
        priceThemeNameLabel: "Tema pubblicato",
        priceThemeNameUnknown: "Il nome del tema pubblicato non è ancora disponibile.",
        priceCustomPriceSelectorsLabel: "Selettori prezzo personalizzati",
        priceCustomCardSelectorsLabel: "Selettori scheda prodotto personalizzati",
        priceCustomPurchaseSelectorsLabel: "Selettori pulsante di acquisto personalizzati",
        priceCustomSelectorsHelp:
            "Selettori CSS facoltativi separati da virgole. Lascia vuoto per usare l’adattatore integrato.",
        priceCustomizeMessagesHeading: "Personalizza messaggi",
        priceAdvancedThemeHeading: "Impostazioni tema avanzate",
    },
    nl: {
        storeSettingCardTitle: "Winkelinstellingen",
        guestCheckoutHeading: "Gastafrekening",
        guestCheckoutSectionHelp:
            "Stuur niet-geautoriseerde shoppers weg van afrekenen en Nu kopen.",
        redirectGuestsLabel: "Gasten wegsturen van afrekenen en Nu kopen",
        redirectGuestsHelp: "Schakel de app-embed (of het registratieformulierblok) in je thema in.",
        accountIconRedirectDestinationWarning:
            "Je registratiepagina ontbreekt of is niet gepubliceerd. Accountpictogram-omleiding blijft bij native Shopify-navigatie tot de pagina beschikbaar is. Publicatiestatus is onafhankelijk van deze instelling.",
        nativeAccountMenuHeading: "Native Shopify-accountmenu",
        nativeAccountMenuHelp:
            "Horizon, Hyper en andere thema’s met Shopify’s accountcomponent tonen links uit een Online Store-menu (meestal customer-account-main-menu). Voeg je gepubliceerde Approvefy-registratiepagina toe aan dat menu in plaats van het native blad te vervangen.",
        nativeAccountMenuSignedInNote:
            "Shopify bepaalt de indeling van het native blad. Gedeelde menulinks kunnen ook voor ingelogde klanten verschijnen.",
        nativeAccountMenuSelectLabel: "Klantaccountmenu",
        nativeAccountMenuRefreshLabel: "Menustatus vernieuwen",
        nativeAccountMenuAddRegisterLabel: "Registreren-link aan menu toevoegen",
        nativeAccountMenuConfirmHeading: "Klantaccountmenu bijwerken?",
        nativeAccountMenuConfirmBody:
            "Approvefy voegt één Registreren-item toe naar je gepubliceerde registratiepagina. Bestaande items, ID’s, volgorde, geneste links, Bestellingen en Profiel blijven behouden. Duplicaten worden overgeslagen.",
        nativeAccountMenuConfirmAction: "Bevestigen en Registreren toevoegen",
        nativeAccountMenuCancelLabel: "Annuleren",
        nativeAccountMenuScopesHeading: "Navigatierechten vereist",
        nativeAccountMenuManualHeading: "Handmatige setup",
        nativeAccountMenuStatusPresent: "Registreren-link staat in dit menu",
        nativeAccountMenuStatusMissing: "Registreren-link ontbreekt nog in dit menu",
        nativeAccountMenuRemoveRegisterLabel: "Registreren-link uit menu verwijderen",
        nativeAccountMenuRemoveConfirmHeading: "Registreren uit klantaccountmenu verwijderen?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy verwijdert alleen items die naar je registratiepagina wijzen. Bestellingen, Profiel en overige links blijven. Van accountervaring wisselen verwijdert navigatielinks niet automatisch.",
        nativeAccountMenuRemoveConfirmAction: "Bevestigen en Registreren verwijderen",
        customerLoginHeading: "Klantlogin",
        customerLoginSectionHelp: "Accounttype en bestemming van shoppers na inloggen.",
        postLoginRedirectLabel: "Na inloggen klanten sturen naar",
        postLoginRedirectHelp:
            "Alleen winkelpad, bijv. / of /pages/customer-registration. Onafhankelijk van omleidingen van het accountpictogram.",
        customerAccountHeading: "Klantaccountlinks",
        customerAccountSectionHelp:
            "Omleiding van het accountpictogram en inlogtabbladen van het registratieformulier.",
        showAuthTabsLabel: "Toon Inloggen / Registreren-tabbladen op het formulier",
        showAuthTabsHelp:
            "Indien ingeschakeld zien gasten een Inloggen / Registreren-schakelaar boven het formulier. Schakel uit om alleen het registratieformulier te tonen.",
        redirectUrlLabel: "URL registratieformulierpagina",
        redirectUrlPlaceholder: "/pages/contact of https://…",
        redirectUrlHelp: "Waar gasten naartoe gaan als ze worden geblokkeerd.",
        loggedInCustomersHeading: "Ingelogde klanten",
        blockLoggedInLabel: "Klanten zonder goedkeuringslabel doorsturen",
        blockLoggedInHelp: "Vereist omleiding van gastafrekening.",
        popupMessageLabel: "Pop-upbericht",
        popupMessageHelp: "Getoond vóór de omleiding.",
        approvalPopupHeading: "Goedkeuringspop-up bij afrekenen",
        approvalPopupHelp:
            "Getoond in de winkel vóór het afrekenen waar Theme App Extensions kunnen onderscheppen.",
        showApprovalPopupLabel: "Goedkeuringspop-up inschakelen",
        showApprovalPopupHelp:
            "Indien uit worden klanten zonder pop-up omgeleid. Labels blijven behouden.",
        approvalPopupTitleLabel: "Pop-uptitel",
        approvalPopupPendingLabel: "Bericht bij openstaande goedkeuring",
        approvalPopupPendingHelp:
            "Getoond aan ingelogde klanten met een openstaande registratie.",
        approvalPopupRegisterLabel: "Label knop Registreren",
        approvalPopupSignInLabel: "Label knop Inloggen",
        previewPopupButtonLabel: "Voorbeeld",
        previewPopupCloseLabel: "Sluiten",
        previewPopupDisclaimer:
            "Alleen Admin-voorbeeld. Registreren opent uw registratiepagina; Inloggen gebruikt Shopify-authenticatie.",
        registrationPageHeading: "Registratiepagina",
        registrationPageSectionHelp:
            "Bestemmingspagina voor registratie- en afrekenomleidingen.",
        registrationPageWarningHeading: "Registratiepagina niet beschikbaar",
        registrationPageStatusPublished: "Gepubliceerd",
        registrationPageStatusUnpublished: "Niet gepubliceerd",
        registrationPageStatusMissing: "Ontbreekt",
        registrationPageStatusCustom: "Aangepaste URL",
        registrationPageStatusUnknown: "Onbekend",
        viewRegistrationPageLabel: "Registratiepagina bekijken",
        checkoutExperienceHeading: "Afrekenervaring",
        checkoutExperienceHelp:
            "Hoe niet-geautoriseerde shoppers in de winkel worden behandeld. Native winkelwagen- en afrekenvalidatie blijft de serverautoriteit.",
        checkoutExperienceLabel: "Wanneer afrekenen is geblokkeerd",
        experiencePopupLabel: "Goedkeuringspop-up tonen",
        experiencePopupHelp:
            "Aanbevolen. Dual-CTA-pop-up vóór afrekenen waar Theme App Extensions kunnen onderscheppen.",
        experienceRedirectLabel: "Doorverwijzen naar registratiepagina",
        experienceRedirectHelp:
            "Stuur niet-geautoriseerde shoppers rechtstreeks naar uw registratiepagina.",
        experienceNativeLabel: "Alleen native Shopify-bericht",
        experienceNativeHelp:
            "Geen winkelpop-up of omleiding. Native afrekenvalidatie toont het bericht van Shopify.",
        experienceRecommendedBadge: "Aanbevolen",
        experienceLegacyBannerHeading: "Alleen winkelbescherming",
        experienceLegacyBannerBody:
            "Native Checkout Protection is uit. Deze modus onderschept nog steeds in de winkel. Schakel Tag- of Strict B2B-bescherming in voor gezaghebbende serverblokkering.",
        experienceNativeInactiveBannerHeading: "Native bescherming niet bevestigd als actief",
        experienceNativeInactiveBannerBody:
            "Checkout Protection is geconfigureerd maar niet op afstand bevestigd als actief. Winkelervaring geldt nog steeds; herstel synchronisatie onder Checkout Protection indien nodig.",
        defaultLoggedInBlockedMessage:
            "Vul na uw bestelling het registratieformulier in.",
        priceVisibilityHeading: "Prijzichtbaarheid",
        priceVisibilityHelp:
            "Verberg winkelprijzen totdat een shopper aan de geselecteerde toegangsregel voldoet. Standaard uitgeschakeld.",
        priceVisibilitySecurityHeading: "Verbergen in de winkel is geen vertrouwelijke prijsstelling",
        priceVisibilitySecurityNotice:
            "Dit verbergt prijzen alleen in de winkel. Openbare Shopify-productgegevens kunnen catalogusprijzen nog steeds tonen. Vertrouwelijke B2B-prijzen vereisen Shopify-catalogi of prijslijsten.",
        priceRestrictionEnableLabel: "Prijsbeperking inschakelen",
        priceRestrictionEnableHelp:
            "Als dit uit staat, tonen thema’s prijzen normaal. Bestaande checkoutbescherming blijft ongewijzigd.",
        priceVisibilityWhoCanSeeLabel: "Wie kan prijzen zien?",
        priceVisibilityLoggedIn: "Alle ingelogde klanten",
        priceVisibilityShopifyB2b: "Shopify B2B-klanten",
        priceVisibilityApprovefyApproved: "Alleen door Approvefy goedgekeurde klanten",
        priceHidePurchaseLabel: "Aankoopknoppen verbergen voor beperkte klanten",
        priceHidePurchaseHelp:
            "Directe aankopen blijven afhankelijk van Checkout Protection.",
        priceLoginButtonTextLabel: "Inlogbericht voor gasten",
        priceRegisterButtonTextLabel: "Bericht bij verplichte registratie",
        pricePendingMessageLabel: "Bericht bij goedkeuring in behandeling",
        priceRejectedMessageLabel: "Bericht bij afgewezen account",
        priceB2bMessageLabel: "Bericht bij vereiste B2B-toegang",
        priceUnavailableMessageLabel: "Bericht bij niet-beschikbare prijs",
        priceResetMessagesLabel: "Berichten terugzetten naar standaard",
        priceVisibilityThemeNotice:
            "Het verbergen van prijzen gebruikt gedeelde themaprijs-hosts en uw eigen selectors. Dawn, Horizon en Trade zijn geverifieerd op basis van de gepubliceerde themanaam. Andere thema’s blijven Gedeeltelijk tot de dekking is bevestigd.",
        priceVisibilityCheckoutNotice:
            "Houd Checkout Protection ingeschakeld als beperkte klanten ook bij de checkout moeten worden geblokkeerd.",
        priceThemeCompatHeading: "Themacompatibiliteit",
        priceThemeCompatHelp:
            "De status is gebaseerd op de naam van het gepubliceerde thema. Bevestig de dekking op het live thema voordat u op prijsverberging vertrouwt.",
        priceThemeStatusVerified: "Ondersteund",
        priceThemeStatusPartial: "Gedeeltelijk",
        priceThemeStatusUnsupported: "Niet ondersteund",
        priceThemeNameLabel: "Gepubliceerd thema",
        priceThemeNameUnknown: "De naam van het gepubliceerde thema is nog niet beschikbaar.",
        priceCustomPriceSelectorsLabel: "Aangepaste prijsselectors",
        priceCustomCardSelectorsLabel: "Aangepaste productkaartselectors",
        priceCustomPurchaseSelectorsLabel: "Aangepaste aankoopknopselectors",
        priceCustomSelectorsHelp:
            "Optionele kommagescheiden CSS-selectors. Laat leeg om de ingebouwde adapter te gebruiken.",
        priceCustomizeMessagesHeading: "Berichten aanpassen",
        priceAdvancedThemeHeading: "Geavanceerde thema-instellingen",
    },
    pl: {
        storeSettingCardTitle: "Ustawienia sklepu",
        guestCheckoutHeading: "Płatność gościa",
        guestCheckoutSectionHelp:
            "Przekieruj nieautoryzowanych kupujących z kasy i opcji Kup teraz.",
        redirectGuestsLabel: "Przekieruj gości z kasy i z opcji Kup teraz",
        redirectGuestsHelp: "Włącz osadzenie aplikacji (lub blok formularza rejestracji) w motywie.",
        accountIconRedirectDestinationWarning:
            "Strona rejestracji jest niedostępna lub nieopublikowana. Przekierowanie ikony konta zachowuje natywną nawigację Shopify, dopóki strona nie będzie dostępna. Stan publikacji jest niezależny od tego ustawienia.",
        nativeAccountMenuHeading: "Natywne menu konta Shopify",
        nativeAccountMenuHelp:
            "Horizon, Hyper i inne motywy z komponentem konta Shopify pokazują linki z menu sklepu online (zwykle customer-account-main-menu). Dodaj opublikowaną stronę rejestracji Approvefy do tego menu zamiast zastępować natywny arkusz.",
        nativeAccountMenuSignedInNote:
            "Shopify kontroluje układ natywnego arkusza. Współdzielone linki menu mogą też pojawić się u zalogowanych klientów.",
        nativeAccountMenuSelectLabel: "Menu konta klienta",
        nativeAccountMenuRefreshLabel: "Odśwież status menu",
        nativeAccountMenuAddRegisterLabel: "Dodaj link Zarejestruj do menu",
        nativeAccountMenuConfirmHeading: "Zaktualizować menu konta klienta?",
        nativeAccountMenuConfirmBody:
            "Approvefy doda pozycję Zarejestruj wskazującą na opublikowaną stronę rejestracji. Istniejące pozycje, ID, kolejność, zagnieżdżone linki, Zamówienia i Profil zostaną zachowane. Duplikaty są pomijane.",
        nativeAccountMenuConfirmAction: "Potwierdź i dodaj Zarejestruj",
        nativeAccountMenuCancelLabel: "Anuluj",
        nativeAccountMenuScopesHeading: "Wymagane uprawnienia nawigacji",
        nativeAccountMenuManualHeading: "Konfiguracja ręczna",
        nativeAccountMenuStatusPresent: "Link Zarejestruj jest w tym menu",
        nativeAccountMenuStatusMissing: "Linku Zarejestruj jeszcze nie ma w tym menu",
        nativeAccountMenuRemoveRegisterLabel: "Usuń link Zarejestruj z menu",
        nativeAccountMenuRemoveConfirmHeading: "Usunąć Zarejestruj z menu konta klienta?",
        nativeAccountMenuRemoveConfirmBody:
            "Approvefy usunie tylko pozycje wskazujące na stronę rejestracji. Zamówienia, Profil i pozostałe linki zostaną. Zmiana doświadczenia konta nie usuwa automatycznie linków nawigacji.",
        nativeAccountMenuRemoveConfirmAction: "Potwierdź i usuń Zarejestruj",
        customerLoginHeading: "Logowanie klienta",
        customerLoginSectionHelp: "Typ konta i miejsce docelowe kupujących po zalogowaniu.",
        postLoginRedirectLabel: "Po zalogowaniu wyślij klientów do",
        postLoginRedirectHelp:
            "Tylko ścieżka sklepu, np. / lub /pages/customer-registration. Niezależne od przekierowań ikony konta.",
        customerAccountHeading: "Linki konta klienta",
        customerAccountSectionHelp:
            "Przekierowanie ikony konta i karty logowania formularza rejestracji.",
        showAuthTabsLabel: "Pokaż karty Logowanie / Rejestracja na formularzu",
        showAuthTabsHelp:
            "Po włączeniu goście widzą przełącznik Logowanie / Rejestracja nad formularzem. Wyłącz, aby pokazać tylko formularz rejestracji.",
        redirectUrlLabel: "URL strony formularza rejestracji",
        redirectUrlPlaceholder: "/pages/contact lub https://…",
        redirectUrlHelp: "Dokąd trafiają goście po zablokowaniu.",
        loggedInCustomersHeading: "Zalogowani klienci",
        blockLoggedInLabel: "Przekieruj klientów bez zatwierdzonej etykiety",
        blockLoggedInHelp: "Wymaga przekierowania płatności gościa.",
        popupMessageLabel: "Komunikat w oknie",
        popupMessageHelp: "Wyświetlany przed przekierowaniem.",
        approvalPopupHeading: "Okno zatwierdzenia przy kasie",
        approvalPopupHelp:
            "Wyświetlane w sklepie przed kasą, gdy rozszerzenia aplikacji motywu mogą przechwycić.",
        showApprovalPopupLabel: "Włącz okno zatwierdzenia",
        showApprovalPopupHelp:
            "Gdy wyłączone, klienci są przekierowywani bez okna. Etykiety są zachowane.",
        approvalPopupTitleLabel: "Tytuł okna",
        approvalPopupPendingLabel: "Komunikat o oczekującym zatwierdzeniu",
        approvalPopupPendingHelp:
            "Wyświetlany zalogowanym klientom z oczekującą rejestracją.",
        approvalPopupRegisterLabel: "Etykieta przycisku Rejestracja",
        approvalPopupSignInLabel: "Etykieta przycisku Logowanie",
        previewPopupButtonLabel: "Podgląd",
        previewPopupCloseLabel: "Zamknij",
        previewPopupDisclaimer:
            "Tylko podgląd Admin. Rejestracja otwiera stronę rejestracji; Logowanie używa uwierzytelniania Shopify.",
        registrationPageHeading: "Strona rejestracji",
        registrationPageSectionHelp:
            "Strona docelowa rejestracji i przekierowań z kasy.",
        registrationPageWarningHeading: "Strona rejestracji niedostępna",
        registrationPageStatusPublished: "Opublikowana",
        registrationPageStatusUnpublished: "Nieopublikowana",
        registrationPageStatusMissing: "Brak",
        registrationPageStatusCustom: "Niestandardowy URL",
        registrationPageStatusUnknown: "Nieznany",
        viewRegistrationPageLabel: "Zobacz stronę rejestracji",
        checkoutExperienceHeading: "Doświadczenie kasy",
        checkoutExperienceHelp:
            "Jak nieautoryzowani kupujący są obsługiwani w sklepie. Natywna walidacja koszyka i kasy pozostaje autorytetem po stronie serwera.",
        checkoutExperienceLabel: "Gdy kasa jest zablokowana",
        experiencePopupLabel: "Pokaż okno zatwierdzenia",
        experiencePopupHelp:
            "Zalecane. Okno z podwójnym CTA przed kasą, gdy rozszerzenia aplikacji motywu mogą przechwycić.",
        experienceRedirectLabel: "Przekieruj na stronę rejestracji",
        experienceRedirectHelp:
            "Wyślij nieautoryzowanych kupujących bezpośrednio na stronę rejestracji.",
        experienceNativeLabel: "Tylko natywny komunikat Shopify",
        experienceNativeHelp:
            "Bez okna ani przekierowania w sklepie. Natywna walidacja kasy pokazuje komunikat Shopify.",
        experienceRecommendedBadge: "Zalecane",
        experienceLegacyBannerHeading: "Ochrona tylko w sklepie",
        experienceLegacyBannerBody:
            "Natywna ochrona kasy jest wyłączona. Ten tryb nadal przechwytuje w sklepie. Włącz ochronę Tag lub Strict B2B dla autorytatywnego blokowania po stronie serwera.",
        experienceNativeInactiveBannerHeading: "Natywna ochrona niepotwierdzona jako aktywna",
        experienceNativeInactiveBannerBody:
            "Ochrona kasy jest skonfigurowana, ale niepotwierdzona jako aktywna zdalnie. Doświadczenie sklepu nadal obowiązuje; w razie potrzeby napraw synchronizację w Ochronie kasy.",
        defaultLoggedInBlockedMessage:
            "Po złożeniu zamówienia wypełnij formularz rejestracyjny.",
        priceVisibilityHeading: "Widoczność cen",
        priceVisibilityHelp:
            "Ukryj ceny w sklepie, dopóki kupujący nie spełni wybranej reguły dostępu. Domyślnie wyłączone.",
        priceVisibilitySecurityHeading: "Ukrywanie w sklepie nie jest poufną wyceną",
        priceVisibilitySecurityNotice:
            "To ukrywa ceny tylko w sklepie. Publiczne dane produktów Shopify mogą nadal ujawniać ceny katalogowe. Poufne ceny B2B wymagają katalogów lub cenników Shopify.",
        priceRestrictionEnableLabel: "Włącz ograniczenie cen",
        priceRestrictionEnableHelp:
            "Gdy wyłączone, motywy pokazują ceny normalnie. Istniejąca ochrona kasy pozostaje bez zmian.",
        priceVisibilityWhoCanSeeLabel: "Kto może widzieć ceny?",
        priceVisibilityLoggedIn: "Wszyscy zalogowani klienci",
        priceVisibilityShopifyB2b: "Klienci B2B Shopify",
        priceVisibilityApprovefyApproved: "Tylko klienci zatwierdzeni przez Approvefy",
        priceHidePurchaseLabel: "Ukryj przyciski zakupu dla klientów z ograniczeniami",
        priceHidePurchaseHelp:
            "Bezpośrednie zakupy nadal zależą od Ochrony kasy.",
        priceLoginButtonTextLabel: "Komunikat logowania dla gości",
        priceRegisterButtonTextLabel: "Komunikat o wymaganej rejestracji",
        pricePendingMessageLabel: "Komunikat oczekiwania na zatwierdzenie",
        priceRejectedMessageLabel: "Komunikat o odrzuconym koncie",
        priceB2bMessageLabel: "Komunikat o wymaganym dostępie B2B",
        priceUnavailableMessageLabel: "Komunikat o niedostępnej cenie",
        priceResetMessagesLabel: "Przywróć domyślne komunikaty",
        priceVisibilityThemeNotice:
            "Ukrywanie cen korzysta ze wspólnych hostów cen motywu oraz własnych selektorów. Dawn, Horizon i Trade są weryfikowane na podstawie nazwy opublikowanego motywu. Inne motywy pozostają Częściowe, dopóki pokrycie nie zostanie potwierdzone.",
        priceVisibilityCheckoutNotice:
            "Pozostaw włączoną Ochronę kasy, jeśli klienci z ograniczeniami mają być też blokowani przy kasie.",
        priceThemeCompatHeading: "Zgodność motywu",
        priceThemeCompatHelp:
            "Status opiera się na nazwie opublikowanego motywu. Potwierdź pokrycie w działającym motywie, zanim polegasz na ukrywaniu cen.",
        priceThemeStatusVerified: "Obsługiwany",
        priceThemeStatusPartial: "Częściowy",
        priceThemeStatusUnsupported: "Nieobsługiwany",
        priceThemeNameLabel: "Opublikowany motyw",
        priceThemeNameUnknown: "Nazwa opublikowanego motywu nie jest jeszcze dostępna.",
        priceCustomPriceSelectorsLabel: "Niestandardowe selektory cen",
        priceCustomCardSelectorsLabel: "Niestandardowe selektory kart produktu",
        priceCustomPurchaseSelectorsLabel: "Niestandardowe selektory przycisków zakupu",
        priceCustomSelectorsHelp:
            "Opcjonalne selektory CSS rozdzielone przecinkami. Pozostaw puste, aby użyć wbudowanego adaptera.",
        priceCustomizeMessagesHeading: "Dostosuj komunikaty",
        priceAdvancedThemeHeading: "Zaawansowane ustawienia motywu",
    },
    pt: {
        storeSettingCardTitle: "Definições da loja",
        guestCheckoutHeading: "Checkout de convidado",
        guestCheckoutSectionHelp:
            "Redirecione compradores não autorizados para fora do checkout e Comprar agora.",
        redirectGuestsLabel: "Redirecionar convidados para fora do checkout e Comprar agora",
        redirectGuestsHelp: "Ative a incorporação da app (ou o bloco Formulário de registo) no tema.",
        accountIconRedirectDestinationWarning:
            "A página de registo está em falta ou não publicada. O redirecionamento do ícone de conta mantém a navegação nativa da Shopify até a página estar disponível. O estado de publicação é independente desta definição.",
        nativeAccountMenuHeading: "Menu de conta nativo da Shopify",
        nativeAccountMenuHelp:
            "Horizon, Hyper e outros temas com o componente de conta da Shopify mostram ligações de um menu da loja online (normalmente customer-account-main-menu). Adicione a página de registo Approvefy publicada a esse menu em vez de substituir a folha nativa.",
        nativeAccountMenuSignedInNote:
            "A Shopify controla o layout da folha nativa. As ligações partilhadas do menu também podem aparecer para clientes com sessão iniciada.",
        nativeAccountMenuSelectLabel: "Menu de conta do cliente",
        nativeAccountMenuRefreshLabel: "Atualizar estado do menu",
        nativeAccountMenuAddRegisterLabel: "Adicionar ligação Registar ao menu",
        nativeAccountMenuConfirmHeading: "Atualizar o menu de conta do cliente?",
        nativeAccountMenuConfirmBody:
            "A Approvefy adicionará um item Registar para a página de registo publicada. Itens existentes, IDs, ordem, ligações aninhadas, Encomendas e Perfil são preservados. Duplicados são ignorados.",
        nativeAccountMenuConfirmAction: "Confirmar e adicionar Registar",
        nativeAccountMenuCancelLabel: "Cancelar",
        nativeAccountMenuScopesHeading: "Permissões de navegação necessárias",
        nativeAccountMenuManualHeading: "Configuração manual",
        nativeAccountMenuStatusPresent: "A ligação Registar está neste menu",
        nativeAccountMenuStatusMissing: "A ligação Registar ainda não está neste menu",
        nativeAccountMenuRemoveRegisterLabel: "Remover ligação Registar do menu",
        nativeAccountMenuRemoveConfirmHeading: "Remover Registar do menu de conta do cliente?",
        nativeAccountMenuRemoveConfirmBody:
            "A Approvefy removerá apenas itens que apontem para a página de registo. Encomendas, Perfil e as restantes ligações mantêm-se. Mudar a experiência de conta não remove automaticamente as ligações de navegação.",
        nativeAccountMenuRemoveConfirmAction: "Confirmar e remover Registar",
        customerLoginHeading: "Início de sessão do cliente",
        customerLoginSectionHelp: "Tipo de conta e destino dos compradores após iniciarem sessão.",
        postLoginRedirectLabel: "Após o início de sessão, enviar clientes para",
        postLoginRedirectHelp:
            "Apenas caminho da loja, p. ex. / ou /pages/customer-registration. Independente dos redirecionamentos do ícone de conta.",
        customerAccountHeading: "Links da conta de cliente",
        customerAccountSectionHelp:
            "Redirecionamento do ícone de conta e separadores de início de sessão do formulário de registo.",
        showAuthTabsLabel: "Mostrar separadores Iniciar sessão / Registar no formulário",
        showAuthTabsHelp:
            "Se ativo, os convidados veem um interruptor Iniciar sessão / Registar acima do formulário. Desative para mostrar apenas o formulário de registo.",
        redirectUrlLabel: "URL da página do formulário de registo",
        redirectUrlPlaceholder: "/pages/contact ou https://…",
        redirectUrlHelp: "Para onde os convidados são enviados quando bloqueados.",
        loggedInCustomersHeading: "Clientes com sessão iniciada",
        blockLoggedInLabel: "Redirecionar clientes sem a etiqueta aprovada",
        blockLoggedInHelp: "Requer o redirecionamento do checkout de convidado.",
        popupMessageLabel: "Mensagem pop-up",
        popupMessageHelp: "Mostrada antes do redirecionamento.",
        approvalPopupHeading: "Pop-up de aprovação do checkout",
        approvalPopupHelp:
            "Mostrado na loja antes do checkout onde as extensões da app do tema podem interceptar.",
        showApprovalPopupLabel: "Ativar pop-up de aprovação",
        showApprovalPopupHelp:
            "Quando desativado, os clientes são redirecionados sem pop-up. Os rótulos são mantidos.",
        approvalPopupTitleLabel: "Título do pop-up",
        approvalPopupPendingLabel: "Mensagem de aprovação pendente",
        approvalPopupPendingHelp:
            "Mostrada a clientes com sessão iniciada e registo pendente.",
        approvalPopupRegisterLabel: "Rótulo do botão Registar",
        approvalPopupSignInLabel: "Rótulo do botão Iniciar sessão",
        previewPopupButtonLabel: "Pré-visualizar",
        previewPopupCloseLabel: "Fechar",
        previewPopupDisclaimer:
            "Pré-visualização apenas do Admin. Registar abre a página de registo; Iniciar sessão usa a autenticação Shopify.",
        registrationPageHeading: "Página de registo",
        registrationPageSectionHelp:
            "Página de destino para registo e redirecionamentos do checkout.",
        registrationPageWarningHeading: "Página de registo indisponível",
        registrationPageStatusPublished: "Publicada",
        registrationPageStatusUnpublished: "Não publicada",
        registrationPageStatusMissing: "Em falta",
        registrationPageStatusCustom: "URL personalizado",
        registrationPageStatusUnknown: "Desconhecido",
        viewRegistrationPageLabel: "Ver página de registo",
        checkoutExperienceHeading: "Experiência de checkout",
        checkoutExperienceHelp:
            "Como os compradores não autorizados são tratados na loja. A validação nativa do carrinho e do checkout permanece a autoridade do lado do servidor.",
        checkoutExperienceLabel: "Quando o checkout está bloqueado",
        experiencePopupLabel: "Mostrar pop-up de aprovação",
        experiencePopupHelp:
            "Recomendado. Pop-up de CTA duplo antes do checkout onde as extensões da app do tema podem interceptar.",
        experienceRedirectLabel: "Redirecionar para a página de registo",
        experienceRedirectHelp:
            "Enviar compradores não autorizados diretamente para a página de registo.",
        experienceNativeLabel: "Apenas mensagem nativa da Shopify",
        experienceNativeHelp:
            "Sem pop-up ou redirecionamento na loja. A validação nativa do checkout mostra a mensagem da Shopify.",
        experienceRecommendedBadge: "Recomendado",
        experienceLegacyBannerHeading: "Proteção apenas na loja",
        experienceLegacyBannerBody:
            "A proteção nativa do checkout está desativada. Este modo ainda intercepta na loja. Ative a proteção Tag ou Strict B2B para bloqueio autoritativo do lado do servidor.",
        experienceNativeInactiveBannerHeading: "Proteção nativa não verificada como ativa",
        experienceNativeInactiveBannerBody:
            "A proteção do checkout está configurada mas não confirmada como ativa remotamente. A experiência da loja ainda se aplica; corrija a sincronização em Proteção do checkout se necessário.",
        defaultLoggedInBlockedMessage:
            "Conclua o formulário de registo após o seu pedido.",
        priceVisibilityHeading: "Visibilidade de preços",
        priceVisibilityHelp:
            "Oculte os preços da loja até o comprador cumprir a regra de acesso selecionada. Desativado por predefinição.",
        priceVisibilitySecurityHeading: "Ocultar na loja não é preço confidencial",
        priceVisibilitySecurityNotice:
            "Isto oculta preços apenas na loja. Os dados públicos de produtos Shopify podem continuar a expor preços de catálogo. Preços B2B confidenciais exigem catálogos ou listas de preços Shopify.",
        priceRestrictionEnableLabel: "Ativar restrição de preços",
        priceRestrictionEnableHelp:
            "Quando desativado, os temas mostram os preços normalmente. A proteção de checkout existente permanece inalterada.",
        priceVisibilityWhoCanSeeLabel: "Quem pode ver os preços?",
        priceVisibilityLoggedIn: "Todos os clientes com sessão iniciada",
        priceVisibilityShopifyB2b: "Clientes B2B da Shopify",
        priceVisibilityApprovefyApproved: "Apenas clientes aprovados pela Approvefy",
        priceHidePurchaseLabel: "Ocultar botões de compra para clientes restritos",
        priceHidePurchaseHelp:
            "Compras diretas continuam a depender da Proteção de checkout.",
        priceLoginButtonTextLabel: "Mensagem de início de sessão para visitantes",
        priceRegisterButtonTextLabel: "Mensagem de registo obrigatório",
        pricePendingMessageLabel: "Mensagem de aprovação pendente",
        priceRejectedMessageLabel: "Mensagem de conta rejeitada",
        priceB2bMessageLabel: "Mensagem de acesso B2B necessário",
        priceUnavailableMessageLabel: "Mensagem de preço indisponível",
        priceResetMessagesLabel: "Repor mensagens predefinidas",
        priceVisibilityThemeNotice:
            "A ocultação de preços usa anfitriões de preço partilhados do tema e os seus seletores personalizados. Dawn, Horizon e Trade são verificados pelo nome do tema publicado. Os outros temas permanecem Parcial até a cobertura ser confirmada.",
        priceVisibilityCheckoutNotice:
            "Mantenha a Proteção de checkout ativa se os clientes restritos também deverem ser bloqueados no checkout.",
        priceThemeCompatHeading: "Compatibilidade do tema",
        priceThemeCompatHelp:
            "O estado baseia-se no nome do tema publicado. Confirme a cobertura no tema em direto antes de depender da ocultação de preços.",
        priceThemeStatusVerified: "Suportado",
        priceThemeStatusPartial: "Parcial",
        priceThemeStatusUnsupported: "Não suportado",
        priceThemeNameLabel: "Tema publicado",
        priceThemeNameUnknown: "O nome do tema publicado ainda não está disponível.",
        priceCustomPriceSelectorsLabel: "Seletores de preço personalizados",
        priceCustomCardSelectorsLabel: "Seletores de cartão de produto personalizados",
        priceCustomPurchaseSelectorsLabel: "Seletores de botão de compra personalizados",
        priceCustomSelectorsHelp:
            "Seletores CSS opcionais separados por vírgulas. Deixe em branco para usar o adaptador integrado.",
        priceCustomizeMessagesHeading: "Personalizar mensagens",
        priceAdvancedThemeHeading: "Definições avançadas do tema",
    },
    ta: {
        storeSettingCardTitle: "கடை அமைப்பு",
        guestCheckoutHeading: "விருந்தினர் பணம் செலுத்தல்",
        redirectGuestsLabel: "விருந்தினர்களை செக் அவுட் மற்றும் «இப்போது வாங்கு» பக்கத்திலிருந்து திருப்பி அனுப்பு",
        redirectGuestsHelp: "தீமில் ஆப் எம்பெட் (அல்லது பதிவுப் படிவத் தொகுதி) இயக்கவும்.",
        accountIconRedirectDestinationWarning:
            "பதிவுப் பக்கம் இல்லை அல்லது வெளியிடப்படவில்லை. பக்கம் கிடைக்கும் வரை account-icon redirect Shopify இயல்பு வழிசெலுத்தலையே பயன்படுத்தும். வெளியீட்டு நிலை இந்த அமைப்பிலிருந்து தனி.",
        customerAccountHeading: "Customer account icon",
        showAuthTabsLabel: "பதிவுப் படிவத்தில் Log in / Sign up டேப்களைக் காட்டு",
        showAuthTabsHelp:
            "இயக்கினால், படிவத்திற்கு மேலே Log in / Sign up switch தெரியும். பதிவுப் படிவம் மட்டும் வேண்டும் என்றால் அணைக்கவும்.",
        redirectUrlLabel: "பதிவுப் படிவப் பக்க URL",
        redirectUrlPlaceholder: "/pages/contact அல்லது https://…",
        redirectUrlHelp: "தடுக்கப்படும்போது விருந்தினர்கள் அனுப்பப்படும் இடம்.",
        loggedInCustomersHeading: "உள்நுழைந்த வாடிக்கையாளர்கள்",
        blockLoggedInLabel: "அங்கீகரிக்கப்பட்ட டேக் இல்லாத வாடிக்கையாளர்களைத் திருப்பி அனுப்பு",
        popupMessageLabel: "பாப்அப் செய்தி",
        popupMessageHelp: "Checkout மற்றும் Buy it now-க்கு திருப்பி அனுப்புவதற்கு முன் காட்டப்படும்.",
        defaultLoggedInBlockedMessage:
            "உங்கள் ஆர்டருக்குப் பிறகு பதிவுப் படிவத்தை நிறைவு செய்யவும்.",
    },
};

export function getSettingsStoreUiStrings(lang: string): SettingsStoreUiStrings {
    const code = normalizeLangCode(lang) || "en";
    return { ...EN, ...(BY_LANG[code] || {}) };
}
