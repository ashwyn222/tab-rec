import type { Config } from "tailwindcss";

export default {
  content: ["./popup.html", "./offscreen.html", "./src/**/*.{ts,tsx,html}"],
  theme: {
    extend: {
      colors: {
        // Merlot palette anchored at #730039 (brand-600 = primary button).
        // Hand-tuned for legible contrast on the dark slate UI.
        brand: {
          50: "#fbeaf0",
          100: "#f6cfdb",
          200: "#ec9eb5",
          300: "#dd7090",
          400: "#c44574",
          500: "#9a1a4f",
          600: "#730039",
          700: "#5a002d",
          800: "#420022",
          900: "#2a0015",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "0 4px 24px -8px rgba(0,0,0,0.18)",
      },
    },
  },
  plugins: [],
} satisfies Config;
