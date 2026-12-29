/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./views/user/profile.ejs"
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  corePlugins: {
    preflight: false
  },
  theme: {
    extend: {},
  },
  plugins: [],
};
