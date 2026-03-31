import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx,html}"],
  theme: {
    extend: {
      colors: {
        ink: "#1d2433",
        paper: "#f6f1e8",
        oat: "#ebe1d2",
        pine: "#335c54",
        rust: "#a1593d",
        gold: "#d4a761",
      },
      fontFamily: {
        display: ["Georgia", "serif"],
        body: ["ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 18px 38px rgba(29, 36, 51, 0.12)",
      },
    },
  },
  plugins: [],
} satisfies Config;

