import { normalizeLangCode } from "./languages";

export type SmtpSetupUiStrings = {
  webmailTab: string;
  gmailStep1: string;
  gmailStep2: string;
  gmailStep3Prefix: string;
  appPasswordLink: string;
  gmailStep3Suffix: string;
  gmailStep4: string;
  gmailStep5: string;
  webmailStep1: string;
  webmailStep2: string;
  webmailStep3: string;
  webmailStep4: string;
  webmailStep5: string;
  webmailStep6: string;
  webmailStep7: string;
};

const EN: SmtpSetupUiStrings = {
  webmailTab: "Webmail / custom domain",
  gmailStep1:
    "Click Use Gmail above — host, port 587, and TLS fill automatically.",
  gmailStep2:
    "Enter your full Gmail in From email and Username (e.g. you@gmail.com).",
  gmailStep3Prefix:
    "Turn on 2-Step Verification in your Google Account, then create an",
  appPasswordLink: "App Password",
  gmailStep3Suffix: "Use that password here — not your normal Gmail password.",
  gmailStep4: "Paste the App Password in the Password field.",
  gmailStep5: "Click Save at the top of this page.",
  webmailStep1:
    "Get SMTP details from your email or hosting provider (Hostinger, GoDaddy, cPanel, etc.).",
  webmailStep2:
    "Enter the SMTP host they give you (e.g. smtp.hostinger.com, mail.yourdomain.com).",
  webmailStep3:
    "Set Port to 587 with TLS on, or 465 if your provider says SSL only — check their docs.",
  webmailStep4:
    "From email and Username: your full address (e.g. info@yourstore.com).",
  webmailStep5: "Password: the mailbox password from your provider.",
  webmailStep6: "From name: how customers see the sender (e.g. Your Store).",
  webmailStep7: "Click Save at the top of this page.",
};

type Lang = "fr" | "de" | "es" | "it" | "nl" | "pl" | "pt";

const BY_LANG: Record<Lang, SmtpSetupUiStrings> = {
  fr: {
    "webmailTab": "Webmail / domaine personnalisé",
    "gmailStep1": "Cliquez sur Utiliser Gmail ci-dessus — l’hôte, le port 587 et TLS se remplissent automatiquement.",
    "gmailStep2": "Saisissez votre adresse Gmail complète dans E-mail d’expéditeur et Nom d’utilisateur (ex. vous@gmail.com).",
    "gmailStep3Prefix": "Activez la validation en deux étapes dans votre compte Google, puis créez un",
    "appPasswordLink": "mot de passe d’application",
    "gmailStep3Suffix": "Utilisez ce mot de passe ici — pas votre mot de passe Gmail habituel.",
    "gmailStep4": "Collez le mot de passe d’application dans le champ Mot de passe.",
    "gmailStep5": "Cliquez sur Enregistrer en haut de cette page.",
    "webmailStep1": "Obtenez les paramètres SMTP auprès de votre fournisseur e-mail ou hébergeur (Hostinger, GoDaddy, cPanel, etc.).",
    "webmailStep2": "Saisissez l’hôte SMTP fourni (ex. smtp.hostinger.com, mail.votredomaine.com).",
    "webmailStep3": "Port 587 avec TLS activé, ou 465 si votre fournisseur impose SSL uniquement — consultez sa documentation.",
    "webmailStep4": "E-mail d’expéditeur et nom d’utilisateur : votre adresse complète (ex. info@votreboutique.com).",
    "webmailStep5": "Mot de passe : le mot de passe de la boîte fourni par votre hébergeur.",
    "webmailStep6": "Nom d’expéditeur : ce que voient les clients (ex. Votre boutique).",
    "webmailStep7": "Cliquez sur Enregistrer en haut de cette page."
  },
  de: {
    "webmailTab": "Webmail / eigene Domain",
    "gmailStep1": "Klicken Sie oben auf Gmail verwenden — Host, Port 587 und TLS werden automatisch ausgefüllt.",
    "gmailStep2": "Geben Sie Ihre vollständige Gmail-Adresse unter Absender-E-Mail und Benutzername ein (z. B. sie@gmail.com).",
    "gmailStep3Prefix": "Aktivieren Sie die Bestätigung in zwei Schritten in Ihrem Google-Konto und erstellen Sie ein",
    "appPasswordLink": "App-Passwort",
    "gmailStep3Suffix": "Verwenden Sie dieses Passwort hier — nicht Ihr normales Gmail-Passwort.",
    "gmailStep4": "Fügen Sie das App-Passwort in das Feld Passwort ein.",
    "gmailStep5": "Klicken Sie oben auf dieser Seite auf Speichern.",
    "webmailStep1": "Holen Sie die SMTP-Daten von Ihrem E-Mail- oder Hosting-Anbieter (Hostinger, GoDaddy, cPanel usw.).",
    "webmailStep2": "Tragen Sie den angegebenen SMTP-Host ein (z. B. smtp.hostinger.com, mail.ihredomain.de).",
    "webmailStep3": "Port 587 mit TLS, oder 465 wenn nur SSL erlaubt ist — siehe Anbieterdokumentation.",
    "webmailStep4": "Absender-E-Mail und Benutzername: Ihre vollständige Adresse (z. B. info@ihrshop.de).",
    "webmailStep5": "Passwort: das Postfachpasswort Ihres Anbieters.",
    "webmailStep6": "Absendername: wie Kunden den Absender sehen (z. B. Ihr Shop).",
    "webmailStep7": "Klicken Sie oben auf dieser Seite auf Speichern."
  },
  es: {
    "webmailTab": "Webmail / dominio personalizado",
    "gmailStep1": "Haga clic en Usar Gmail arriba: el host, el puerto 587 y TLS se completan automáticamente.",
    "gmailStep2": "Introduzca su Gmail completo en Correo de envío y Usuario (p. ej. usted@gmail.com).",
    "gmailStep3Prefix": "Active la verificación en dos pasos en su cuenta de Google y cree una",
    "appPasswordLink": "contraseña de aplicación",
    "gmailStep3Suffix": "Use esa contraseña aquí, no su contraseña habitual de Gmail.",
    "gmailStep4": "Pegue la contraseña de aplicación en el campo Contraseña.",
    "gmailStep5": "Haga clic en Guardar en la parte superior de esta página.",
    "webmailStep1": "Obtenga los datos SMTP de su proveedor de correo u hosting (Hostinger, GoDaddy, cPanel, etc.).",
    "webmailStep2": "Introduzca el host SMTP indicado (p. ej. smtp.hostinger.com, mail.sutienda.com).",
    "webmailStep3": "Puerto 587 con TLS activado, o 465 si solo permite SSL — consulte su documentación.",
    "webmailStep4": "Correo de envío y usuario: su dirección completa (p. ej. info@sutienda.com).",
    "webmailStep5": "Contraseña: la del buzón según su proveedor.",
    "webmailStep6": "Nombre del remitente: cómo lo ven los clientes (p. ej. Su tienda).",
    "webmailStep7": "Haga clic en Guardar en la parte superior de esta página."
  },
  it: {
    "webmailTab": "Webmail / dominio personalizzato",
    "gmailStep1": "Fai clic su Usa Gmail sopra: host, porta 587 e TLS si compilano automaticamente.",
    "gmailStep2": "Inserisci il Gmail completo in Email mittente e Nome utente (es. tuo@gmail.com).",
    "gmailStep3Prefix": "Attiva la verifica in due passaggi nel tuo account Google e crea una",
    "appPasswordLink": "password per le app",
    "gmailStep3Suffix": "Usa quella password qui, non la password Gmail normale.",
    "gmailStep4": "Incolla la password per le app nel campo Password.",
    "gmailStep5": "Fai clic su Salva in alto in questa pagina.",
    "webmailStep1": "Ottieni i dati SMTP dal provider email o hosting (Hostinger, GoDaddy, cPanel, ecc.).",
    "webmailStep2": "Inserisci l’host SMTP fornito (es. smtp.hostinger.com, mail.tuonegozio.it).",
    "webmailStep3": "Porta 587 con TLS attivo, oppure 465 se è richiesto solo SSL — controlla la documentazione.",
    "webmailStep4": "Email mittente e utente: indirizzo completo (es. info@tuonegozio.it).",
    "webmailStep5": "Password: quella della casella fornita dal provider.",
    "webmailStep6": "Nome mittente: come appare ai clienti (es. Il tuo negozio).",
    "webmailStep7": "Fai clic su Salva in alto in questa pagina."
  },
  nl: {
    "webmailTab": "Webmail / eigen domein",
    "gmailStep1": "Klik hierboven op Gmail gebruiken — host, poort 587 en TLS worden automatisch ingevuld.",
    "gmailStep2": "Vul uw volledige Gmail in bij Afzender-e-mail en Gebruikersnaam (bijv. u@gmail.com).",
    "gmailStep3Prefix": "Schakel tweestapsverificatie in op uw Google-account en maak een",
    "appPasswordLink": "app-wachtwoord",
    "gmailStep3Suffix": "Gebruik dat wachtwoord hier — niet uw normale Gmail-wachtwoord.",
    "gmailStep4": "Plak het app-wachtwoord in het veld Wachtwoord.",
    "gmailStep5": "Klik bovenaan deze pagina op Opslaan.",
    "webmailStep1": "Vraag SMTP-gegevens op bij uw e-mail- of hostingprovider (Hostinger, GoDaddy, cPanel, enz.).",
    "webmailStep2": "Vul de opgegeven SMTP-host in (bijv. smtp.hostinger.com, mail.uwshop.nl).",
    "webmailStep3": "Poort 587 met TLS aan, of 465 als alleen SSL is toegestaan — zie documentatie.",
    "webmailStep4": "Afzender-e-mail en gebruikersnaam: uw volledige adres (bijv. info@uwshop.nl).",
    "webmailStep5": "Wachtwoord: het mailboxwachtwoord van uw provider.",
    "webmailStep6": "Afzendernaam: zoals klanten de afzender zien (bijv. Uw winkel).",
    "webmailStep7": "Klik bovenaan deze pagina op Opslaan."
  },
  pl: {
    "webmailTab": "Webmail / własna domena",
    "gmailStep1": "Kliknij Użyj Gmail powyżej — host, port 587 i TLS uzupełnią się automatycznie.",
    "gmailStep2": "Wpisz pełny Gmail w polach E-mail nadawcy i Nazwa użytkownika (np. ty@gmail.com).",
    "gmailStep3Prefix": "Włącz weryfikację dwuetapową w koncie Google, a następnie utwórz",
    "appPasswordLink": "hasło aplikacji",
    "gmailStep3Suffix": "Użyj tego hasła tutaj — nie zwykłego hasła do Gmaila.",
    "gmailStep4": "Wklej hasło aplikacji w polu Hasło.",
    "gmailStep5": "Kliknij Zapisz u góry tej strony.",
    "webmailStep1": "Uzyskaj dane SMTP od dostawcy poczty lub hostingu (Hostinger, GoDaddy, cPanel itd.).",
    "webmailStep2": "Wpisz podany host SMTP (np. smtp.hostinger.com, mail.twójsklep.pl).",
    "webmailStep3": "Port 587 z TLS lub 465 jeśli wymagane jest tylko SSL — sprawdź dokumentację.",
    "webmailStep4": "E-mail nadawcy i użytkownik: pełny adres (np. info@twójsklep.pl).",
    "webmailStep5": "Hasło: hasło skrzynki od dostawcy.",
    "webmailStep6": "Nazwa nadawcy: jak widzą ją klienci (np. Twój sklep).",
    "webmailStep7": "Kliknij Zapisz u góry tej strony."
  },
  pt: {
    "webmailTab": "Webmail / domínio personalizado",
    "gmailStep1": "Clique em Usar Gmail acima — anfitrião, porta 587 e TLS preenchem-se automaticamente.",
    "gmailStep2": "Introduza o Gmail completo em E-mail do remetente e Nome de utilizador (ex. voce@gmail.com).",
    "gmailStep3Prefix": "Ative a verificação em dois passos na conta Google e crie uma",
    "appPasswordLink": "palavra-passe de aplicação",
    "gmailStep3Suffix": "Use essa palavra-passe aqui — não a palavra-passe normal do Gmail.",
    "gmailStep4": "Cole a palavra-passe de aplicação no campo Palavra-passe.",
    "gmailStep5": "Clique em Guardar no topo desta página.",
    "webmailStep1": "Obtenha os dados SMTP do fornecedor de e-mail ou alojamento (Hostinger, GoDaddy, cPanel, etc.).",
    "webmailStep2": "Introduza o anfitrião SMTP indicado (ex. smtp.hostinger.com, mail.aloja.pt).",
    "webmailStep3": "Porta 587 com TLS ativo, ou 465 se apenas SSL for permitido — consulte a documentação.",
    "webmailStep4": "E-mail do remetente e utilizador: endereço completo (ex. info@aloja.pt).",
    "webmailStep5": "Palavra-passe: a da caixa de correio do fornecedor.",
    "webmailStep6": "Nome do remetente: como os clientes veem (ex. A sua loja).",
    "webmailStep7": "Clique em Guardar no topo desta página."
  }
};

export function getSmtpSetupUiStrings(lang: string): SmtpSetupUiStrings {
  const code = normalizeLangCode(lang) || "en";
  return { ...EN, ...(BY_LANG[code as Lang] || {}) };
}