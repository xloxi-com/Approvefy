/**
 * Built-in notification copy for the eight admin/email languages.
 * Used only when a merchant has not saved their own text.
 */
import { normalizeLangCode } from "../locale-normalize";
import type { EmailKind } from "./types";

export type EmailCopyField = "subject" | "heading" | "message" | "buttonText" | "buttonUrl" | "footer";

export type EmailBuiltinCopy = Record<EmailCopyField, string>;

const YEAR = `{{ 'now' | date: "%Y" }}`;

function pack(
  approval: EmailBuiltinCopy,
  rejection: EmailBuiltinCopy,
): Record<EmailKind, EmailBuiltinCopy> {
  return { approval, rejection };
}

const COPY: Record<string, Record<EmailKind, EmailBuiltinCopy>> = {
  en: pack(
    {
      subject: "Your account is approved — {{ shop.name }}",
      heading: "Account approved",
      message:
        "Hello {{ customer.first_name }},\n\nYour customer account at {{ shop.name }} has been approved. Sign in below to get started.\n\nThe {{ shop.name }} team",
      buttonText: "Sign in",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Update on your registration — {{ shop.name }}",
      heading: "Registration not approved",
      message:
        "Hello {{ customer.first_name }},\n\nThank you for your interest in {{ shop.name }}. We cannot approve this registration at this time. Contact us if you have questions.\n\nThe {{ shop.name }} team",
      buttonText: "Contact us",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  fr: pack(
    {
      subject: "Votre compte est approuvé — {{ shop.name }}",
      heading: "Compte approuvé",
      message:
        "Bonjour {{ customer.first_name }},\n\nVotre compte client chez {{ shop.name }} a été approuvé. Connectez-vous ci-dessous pour commencer.\n\nL'équipe {{ shop.name }}",
      buttonText: "Se connecter",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Mise à jour de votre inscription — {{ shop.name }}",
      heading: "Inscription non approuvée",
      message:
        "Bonjour {{ customer.first_name }},\n\nMerci de votre intérêt pour {{ shop.name }}. Nous ne pouvons pas approuver cette inscription pour le moment. Contactez-nous si vous avez des questions.\n\nL'équipe {{ shop.name }}",
      buttonText: "Nous contacter",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  de: pack(
    {
      subject: "Ihr Konto wurde genehmigt — {{ shop.name }}",
      heading: "Konto genehmigt",
      message:
        "Guten Tag {{ customer.first_name }},\n\nIhr Kundenkonto bei {{ shop.name }} wurde genehmigt. Melden Sie sich unten an, um zu starten.\n\nDas Team von {{ shop.name }}",
      buttonText: "Anmelden",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aktualisierung Ihrer Registrierung — {{ shop.name }}",
      heading: "Registrierung nicht genehmigt",
      message:
        "Guten Tag {{ customer.first_name }},\n\nVielen Dank für Ihr Interesse an {{ shop.name }}. Wir können diese Registrierung derzeit nicht genehmigen. Bei Fragen kontaktieren Sie uns bitte.\n\nDas Team von {{ shop.name }}",
      buttonText: "Kontakt aufnehmen",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  es: pack(
    {
      subject: "Tu cuenta está aprobada — {{ shop.name }}",
      heading: "Cuenta aprobada",
      message:
        "Hola {{ customer.first_name }},\n\nTu cuenta de cliente en {{ shop.name }} ha sido aprobada. Inicia sesión abajo para comenzar.\n\nEl equipo de {{ shop.name }}",
      buttonText: "Iniciar sesión",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Actualización de tu registro — {{ shop.name }}",
      heading: "Registro no aprobado",
      message:
        "Hola {{ customer.first_name }},\n\nGracias por tu interés en {{ shop.name }}. No podemos aprobar este registro en este momento. Contáctanos si tienes preguntas.\n\nEl equipo de {{ shop.name }}",
      buttonText: "Contactarnos",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  it: pack(
    {
      subject: "Il tuo account è approvato — {{ shop.name }}",
      heading: "Account approvato",
      message:
        "Ciao {{ customer.first_name }},\n\nIl tuo account cliente su {{ shop.name }} è stato approvato. Accedi qui sotto per iniziare.\n\nIl team di {{ shop.name }}",
      buttonText: "Accedi",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aggiornamento sulla tua registrazione — {{ shop.name }}",
      heading: "Registrazione non approvata",
      message:
        "Ciao {{ customer.first_name }},\n\nGrazie per il tuo interesse in {{ shop.name }}. Al momento non possiamo approvare questa registrazione. Contattaci se hai domande.\n\nIl team di {{ shop.name }}",
      buttonText: "Contattaci",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  nl: pack(
    {
      subject: "Je account is goedgekeurd — {{ shop.name }}",
      heading: "Account goedgekeurd",
      message:
        "Hallo {{ customer.first_name }},\n\nJe klantaccount bij {{ shop.name }} is goedgekeurd. Log hieronder in om te beginnen.\n\nHet team van {{ shop.name }}",
      buttonText: "Inloggen",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Update over je registratie — {{ shop.name }}",
      heading: "Registratie niet goedgekeurd",
      message:
        "Hallo {{ customer.first_name }},\n\nBedankt voor je interesse in {{ shop.name }}. We kunnen deze registratie nu niet goedkeuren. Neem contact op als je vragen hebt.\n\nHet team van {{ shop.name }}",
      buttonText: "Contact opnemen",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  pl: pack(
    {
      subject: "Twoje konto zostało zatwierdzone — {{ shop.name }}",
      heading: "Konto zatwierdzone",
      message:
        "Dzień dobry {{ customer.first_name }},\n\nTwoje konto klienta w {{ shop.name }} zostało zatwierdzone. Zaloguj się poniżej, aby rozpocząć.\n\nZespół {{ shop.name }}",
      buttonText: "Zaloguj się",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aktualizacja Twojej rejestracji — {{ shop.name }}",
      heading: "Rejestracja niezatwierdzona",
      message:
        "Dzień dobry {{ customer.first_name }},\n\nDziękujemy za zainteresowanie {{ shop.name }}. Nie możemy teraz zatwierdzić tej rejestracji. Skontaktuj się z nami, jeśli masz pytania.\n\nZespół {{ shop.name }}",
      buttonText: "Skontaktuj się",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  pt: pack(
    {
      subject: "A sua conta foi aprovada — {{ shop.name }}",
      heading: "Conta aprovada",
      message:
        "Olá {{ customer.first_name }},\n\nA sua conta de cliente em {{ shop.name }} foi aprovada. Inicie sessão abaixo para começar.\n\nA equipa {{ shop.name }}",
      buttonText: "Iniciar sessão",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Atualização do seu registo — {{ shop.name }}",
      heading: "Registo não aprovado",
      message:
        "Olá {{ customer.first_name }},\n\nObrigado pelo seu interesse em {{ shop.name }}. Não podemos aprovar este registo neste momento. Contacte-nos se tiver questões.\n\nA equipa {{ shop.name }}",
      buttonText: "Contactar-nos",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
};

/** Previous built-in strings. Still treated as uncustomized so merchants keep receiving defaults. */
const PREVIOUS_COPY: Record<string, Record<EmailKind, EmailBuiltinCopy>> = {
  en: pack(
    {
      subject: "Your account is approved — {{ shop.name }}",
      heading: "Account approved",
      message:
        "Hello {{ customer.first_name }},\n\nYour customer account at {{ shop.name }} has been approved. Use the button below to sign in.\n\nThe {{ shop.name }} team",
      buttonText: "Sign in",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Update on your registration — {{ shop.name }}",
      heading: "Registration update",
      message:
        "Hello {{ customer.first_name }},\n\nThank you for your interest in {{ shop.name }}. We are unable to approve your registration at this time. Contact us if you have questions.\n\nThe {{ shop.name }} team",
      buttonText: "Contact us",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  fr: pack(
    {
      subject: "Votre compte est approuvé — {{ shop.name }}",
      heading: "Compte approuvé",
      message:
        "Bonjour {{ customer.first_name }},\n\nVotre compte client chez {{ shop.name }} a été approuvé. Utilisez le bouton ci-dessous pour vous connecter.\n\nL'équipe {{ shop.name }}",
      buttonText: "Se connecter",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Mise à jour de votre inscription — {{ shop.name }}",
      heading: "Mise à jour de l'inscription",
      message:
        "Bonjour {{ customer.first_name }},\n\nMerci de votre intérêt pour {{ shop.name }}. Nous ne pouvons pas approuver votre inscription pour le moment. Contactez-nous si vous avez des questions.\n\nL'équipe {{ shop.name }}",
      buttonText: "Nous contacter",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  de: pack(
    {
      subject: "Ihr Konto wurde genehmigt — {{ shop.name }}",
      heading: "Konto genehmigt",
      message:
        "Guten Tag {{ customer.first_name }},\n\nIhr Kundenkonto bei {{ shop.name }} wurde genehmigt. Melden Sie sich über die Schaltfläche unten an.\n\nDas Team von {{ shop.name }}",
      buttonText: "Anmelden",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aktualisierung Ihrer Registrierung — {{ shop.name }}",
      heading: "Registrierung aktualisiert",
      message:
        "Guten Tag {{ customer.first_name }},\n\nVielen Dank für Ihr Interesse an {{ shop.name }}. Wir können Ihre Registrierung derzeit nicht genehmigen. Bei Fragen kontaktieren Sie uns bitte.\n\nDas Team von {{ shop.name }}",
      buttonText: "Kontakt aufnehmen",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  es: pack(
    {
      subject: "Tu cuenta está aprobada — {{ shop.name }}",
      heading: "Cuenta aprobada",
      message:
        "Hola {{ customer.first_name }},\n\nTu cuenta de cliente en {{ shop.name }} ha sido aprobada. Usa el botón de abajo para iniciar sesión.\n\nEl equipo de {{ shop.name }}",
      buttonText: "Iniciar sesión",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Actualización de tu registro — {{ shop.name }}",
      heading: "Actualización del registro",
      message:
        "Hola {{ customer.first_name }},\n\nGracias por tu interés en {{ shop.name }}. No podemos aprobar tu registro en este momento. Contáctanos si tienes preguntas.\n\nEl equipo de {{ shop.name }}",
      buttonText: "Contactarnos",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  it: pack(
    {
      subject: "Il tuo account è approvato — {{ shop.name }}",
      heading: "Account approvato",
      message:
        "Ciao {{ customer.first_name }},\n\nIl tuo account cliente su {{ shop.name }} è stato approvato. Usa il pulsante qui sotto per accedere.\n\nIl team di {{ shop.name }}",
      buttonText: "Accedi",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aggiornamento sulla tua registrazione — {{ shop.name }}",
      heading: "Aggiornamento registrazione",
      message:
        "Ciao {{ customer.first_name }},\n\nGrazie per il tuo interesse in {{ shop.name }}. Al momento non possiamo approvare la tua registrazione. Contattaci se hai domande.\n\nIl team di {{ shop.name }}",
      buttonText: "Contattaci",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  nl: pack(
    {
      subject: "Je account is goedgekeurd — {{ shop.name }}",
      heading: "Account goedgekeurd",
      message:
        "Hallo {{ customer.first_name }},\n\nJe klantaccount bij {{ shop.name }} is goedgekeurd. Gebruik de knop hieronder om in te loggen.\n\nHet team van {{ shop.name }}",
      buttonText: "Inloggen",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Update over je registratie — {{ shop.name }}",
      heading: "Registratie-update",
      message:
        "Hallo {{ customer.first_name }},\n\nBedankt voor je interesse in {{ shop.name }}. We kunnen je registratie op dit moment niet goedkeuren. Neem contact op als je vragen hebt.\n\nHet team van {{ shop.name }}",
      buttonText: "Contact opnemen",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  pl: pack(
    {
      subject: "Twoje konto zostało zatwierdzone — {{ shop.name }}",
      heading: "Konto zatwierdzone",
      message:
        "Dzień dobry {{ customer.first_name }},\n\nTwoje konto klienta w {{ shop.name }} zostało zatwierdzone. Użyj przycisku poniżej, aby się zalogować.\n\nZespół {{ shop.name }}",
      buttonText: "Zaloguj się",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Aktualizacja Twojej rejestracji — {{ shop.name }}",
      heading: "Aktualizacja rejestracji",
      message:
        "Dzień dobry {{ customer.first_name }},\n\nDziękujemy za zainteresowanie {{ shop.name }}. Nie możemy teraz zatwierdzić Twojej rejestracji. Skontaktuj się z nami, jeśli masz pytania.\n\nZespół {{ shop.name }}",
      buttonText: "Skontaktuj się",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
  pt: pack(
    {
      subject: "A sua conta foi aprovada — {{ shop.name }}",
      heading: "Conta aprovada",
      message:
        "Olá {{ customer.first_name }},\n\nA sua conta de cliente em {{ shop.name }} foi aprovada. Use o botão abaixo para iniciar sessão.\n\nA equipa {{ shop.name }}",
      buttonText: "Iniciar sessão",
      buttonUrl: "{{ activation_url }}",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
    {
      subject: "Atualização do seu registo — {{ shop.name }}",
      heading: "Atualização do registo",
      message:
        "Olá {{ customer.first_name }},\n\nObrigado pelo seu interesse em {{ shop.name }}. Não podemos aprovar o seu registo neste momento. Contacte-nos se tiver questões.\n\nA equipa {{ shop.name }}",
      buttonText: "Contactar-nos",
      buttonUrl: "{{ shop.url }}/pages/contact",
      footer: `© ${YEAR} {{ shop.name }}`,
    },
  ),
};

const STATUS_LABELS: Record<string, Record<EmailKind, string>> = {
  en: { approval: "Approved", rejection: "Not approved" },
  fr: { approval: "Approuvé", rejection: "Non approuvée" },
  de: { approval: "Genehmigt", rejection: "Nicht genehmigt" },
  es: { approval: "Aprobada", rejection: "No aprobada" },
  it: { approval: "Approvato", rejection: "Non approvata" },
  nl: { approval: "Goedgekeurd", rejection: "Niet goedgekeurd" },
  pl: { approval: "Zatwierdzone", rejection: "Niezatwierdzone" },
  pt: { approval: "Aprovada", rejection: "Não aprovada" },
};

const LEGACY_SUBJECTS = new Set([
  "your account has been approved",
  "your account registration update",
]);

const LEGACY_BODY_PREFIXES = [
  "congratulations! your customer account has been approved",
  "unfortunately, your registration was not approved",
];

/** Short legacy bodies that should fall back to the current built-in message. */
const LEGACY_MESSAGES = new Set([
  "your account has been approved.",
  "your account has been approved",
  "your account registration update.",
  "your account registration update",
]);

function norm(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function matchesCopyPack(
  packs: Record<string, Record<EmailKind, EmailBuiltinCopy>>,
  kind: EmailKind,
  field: EmailCopyField,
  folded: string,
): boolean {
  for (const lang of Object.keys(packs)) {
    const sample = packs[lang][kind][field];
    if (norm(sample) === folded) return true;
  }
  return false;
}

export function builtinEmailCopy(kind: EmailKind, locale: string | null | undefined): EmailBuiltinCopy {
  const code = normalizeLangCode(locale || "") || "en";
  return (COPY[code] || COPY.en)[kind];
}

export function builtinEmailStatusLabel(kind: EmailKind, locale: string | null | undefined): string {
  const code = normalizeLangCode(locale || "") || "en";
  return (STATUS_LABELS[code] || STATUS_LABELS.en)[kind];
}

export function supportedEmailCopyLanguages(): string[] {
  return Object.keys(COPY);
}

const CLASSIC_APPROVAL_COPY: Record<string, Pick<EmailBuiltinCopy, "message" | "buttonText">> = {
  en: {
    message:
      "Hello {{ customer.first_name }},\n\nYour customer account at {{ shop.name }} has been approved. Use the button below to activate your account and set a password. After that, you can log in with your email and password.\n\nThe {{ shop.name }} team",
    buttonText: "Activate Account & Set Password",
  },
  fr: {
    message:
      "Bonjour {{ customer.first_name }},\n\nVotre compte client chez {{ shop.name }} a été approuvé. Utilisez le bouton ci-dessous pour activer votre compte et définir un mot de passe. Vous pourrez ensuite vous connecter.\n\nL'équipe {{ shop.name }}",
    buttonText: "Activer le compte et définir le mot de passe",
  },
  de: {
    message:
      "Guten Tag {{ customer.first_name }},\n\nIhr Kundenkonto bei {{ shop.name }} wurde genehmigt. Aktivieren Sie Ihr Konto über die Schaltfläche unten und legen Sie ein Passwort fest. Danach können Sie sich anmelden.\n\nDas Team von {{ shop.name }}",
    buttonText: "Konto aktivieren und Passwort festlegen",
  },
  es: {
    message:
      "Hola {{ customer.first_name }},\n\nTu cuenta de cliente en {{ shop.name }} ha sido aprobada. Usa el botón de abajo para activar tu cuenta y establecer una contraseña. Después podrás iniciar sesión.\n\nEl equipo de {{ shop.name }}",
    buttonText: "Activar cuenta y establecer contraseña",
  },
  it: {
    message:
      "Ciao {{ customer.first_name }},\n\nIl tuo account cliente su {{ shop.name }} è stato approvato. Usa il pulsante qui sotto per attivare l'account e impostare una password. Poi potrai accedere.\n\nIl team di {{ shop.name }}",
    buttonText: "Attiva account e imposta password",
  },
  nl: {
    message:
      "Hallo {{ customer.first_name }},\n\nJe klantaccount bij {{ shop.name }} is goedgekeurd. Gebruik de knop hieronder om je account te activeren en een wachtwoord in te stellen. Daarna kun je inloggen.\n\nHet team van {{ shop.name }}",
    buttonText: "Account activeren en wachtwoord instellen",
  },
  pl: {
    message:
      "Dzień dobry {{ customer.first_name }},\n\nTwoje konto klienta w {{ shop.name }} zostało zatwierdzone. Użyj przycisku poniżej, aby aktywować konto i ustawić hasło. Następnie możesz się zalogować.\n\nZespół {{ shop.name }}",
    buttonText: "Aktywuj konto i ustaw hasło",
  },
  pt: {
    message:
      "Olá {{ customer.first_name }},\n\nA sua conta de cliente em {{ shop.name }} foi aprovada. Use o botão abaixo para ativar a conta e definir uma palavra-passe. Depois poderá iniciar sessão.\n\nA equipa {{ shop.name }}",
    buttonText: "Ativar conta e definir palavra-passe",
  },
};

export function classicApprovalEmailCopy(
  locale: string | null | undefined,
): Pick<EmailBuiltinCopy, "message" | "buttonText"> {
  const code = normalizeLangCode(locale || "") || "en";
  return CLASSIC_APPROVAL_COPY[code] || CLASSIC_APPROVAL_COPY.en;
}

function matchesClassicApprovalCopy(field: EmailCopyField, folded: string): boolean {
  if (field !== "message" && field !== "buttonText") return false;
  for (const lang of Object.keys(CLASSIC_APPROVAL_COPY)) {
    if (norm(CLASSIC_APPROVAL_COPY[lang][field]) === folded) return true;
  }
  return false;
}

/** True when the stored string is empty or still a built-in / legacy default. */
export function isUncustomizedEmailField(
  kind: EmailKind,
  field: EmailCopyField,
  value: string | null | undefined,
): boolean {
  const raw = (value ?? "").trim();
  if (!raw) return true;
  const folded = norm(raw.replace(/<[^>]+>/g, " "));
  if (field === "subject" && LEGACY_SUBJECTS.has(folded)) return true;
  if (field === "message") {
    if (LEGACY_MESSAGES.has(folded)) return true;
    for (const prefix of LEGACY_BODY_PREFIXES) {
      if (folded.startsWith(prefix)) return true;
    }
  }
  if (matchesCopyPack(COPY, kind, field, folded)) return true;
  if (kind === "approval" && matchesClassicApprovalCopy(field, folded)) return true;
  return matchesCopyPack(PREVIOUS_COPY, kind, field, folded);
}
