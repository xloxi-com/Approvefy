import fs from "node:fs";

const file = "app/lib/translations.server.ts";
let s = fs.readFileSync(file, "utf8");

const packs = {
  EN: {
    continue_to_sign_in: "Continue to Sign In",
    login_classic_description: "Sign in securely using your store customer account on Shopify.",
    login_otp_description:
      "Enter your email address to sign in with a secure one-time verification code sent by Shopify.",
  },
  FR: {
    continue_to_sign_in: "Continuer vers la connexion",
    login_classic_description:
      "Connectez-vous en toute sécurité avec votre compte client Shopify de la boutique.",
    login_otp_description:
      "Saisissez votre adresse e-mail pour vous connecter avec un code de vérification à usage unique envoyé par Shopify.",
  },
  DE: {
    continue_to_sign_in: "Weiter zur Anmeldung",
    login_classic_description:
      "Melden Sie sich sicher mit Ihrem Shopify-Kundenkonto dieses Shops an.",
    login_otp_description:
      "Geben Sie Ihre E-Mail-Adresse ein, um sich mit einem einmaligen Bestätigungscode von Shopify anzumelden.",
  },
  ES: {
    continue_to_sign_in: "Continuar para iniciar sesión",
    login_classic_description:
      "Inicie sesión de forma segura con la cuenta de cliente de Shopify de la tienda.",
    login_otp_description:
      "Introduzca su correo electrónico para iniciar sesión con un código de verificación de un solo uso enviado por Shopify.",
  },
  IT: {
    continue_to_sign_in: "Continua per accedere",
    login_classic_description:
      "Accedi in modo sicuro con l’account cliente Shopify del negozio.",
    login_otp_description:
      "Inserisci il tuo indirizzo e-mail per accedere con un codice di verifica monouso inviato da Shopify.",
  },
  NL: {
    continue_to_sign_in: "Doorgaan naar inloggen",
    login_classic_description:
      "Log veilig in met het Shopify-klantaccount van deze winkel.",
    login_otp_description:
      "Voer uw e-mailadres in om in te loggen met een eenmalige verificatiecode van Shopify.",
  },
  PL: {
    continue_to_sign_in: "Kontynuuj, aby się zalogować",
    login_classic_description:
      "Zaloguj się bezpiecznie za pomocą konta klienta Shopify tego sklepu.",
    login_otp_description:
      "Wprowadź adres e-mail, aby zalogować się za pomocą jednorazowego kodu weryfikacyjnego wysłanego przez Shopify.",
  },
  PT: {
    continue_to_sign_in: "Continuar para iniciar sessão",
    login_classic_description:
      "Inicie sessão de forma segura com a conta de cliente Shopify desta loja.",
    login_otp_description:
      "Introduza o seu e-mail para iniciar sessão com um código de verificação de utilização única enviado pela Shopify.",
  },
};

for (const [lang, vals] of Object.entries(packs)) {
  const marker = `export const DEFAULT_TRANSLATIONS_${lang}`;
  const start = s.indexOf(marker);
  if (start < 0) throw new Error(`missing ${lang}`);
  const brace = s.indexOf("{", start);
  let depth = 0;
  let end = brace;
  for (; end < s.length; end++) {
    if (s[end] === "{") depth++;
    else if (s[end] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  let block = s.slice(brace, end + 1);
  if (block.includes("continue_to_sign_in:")) {
    console.log(lang, "already has keys");
    continue;
  }
  const insert = Object.entries(vals)
    .map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`)
    .join("\n");
  // insert before closing }
  block = block.slice(0, -1) + "\n" + insert + "\n}";
  s = s.slice(0, brace) + block + s.slice(end + 1);
  console.log("added", lang);
}

fs.writeFileSync(file, s);
console.log("done");
