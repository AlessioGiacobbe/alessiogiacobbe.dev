/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./pages/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        surface: "var(--color-surface)",
        ink:     "var(--color-ink)",
        muted:   "var(--color-muted)",
        line:    "var(--color-line)",
        pen:     { DEFAULT: "var(--color-pen)", edge: "var(--color-pen-edge)", soft: "var(--color-pen-soft)" },
        marker:  "var(--color-marker)",
      },
    },
  },
  plugins: [],
}
