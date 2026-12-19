/** @type {import('tailwindcss').Config} */
module.exports = {
  prefix: "ap-",
  important: ".approvefy-registration",
  corePlugins: {
    preflight: false,
  },
  content: [
    "./extensions-src/registration-form/**/*.{js,css}",
    "./extensions-src/registration-form/styles/registration-form.css",
    // Liquid-first markup uses the same ap-* utility contract as JS enhancement.
    "./extensions/registration-form/blocks/**/*.liquid",
    "./extensions/registration-form/snippets/**/*.liquid",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};