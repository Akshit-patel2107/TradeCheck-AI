import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          900: "#0A1A3A",
          700: "#17306B",
          DEFAULT: "#0A1A3A",
        },
        teal: {
          500: "#14B8A6",
          100: "#CCFBF1",
          DEFAULT: "#14B8A6",
        },
        amber: {
          500: "#F59E0B",
        },
        red: {
          500: "#EF4444",
        },
        ink: {
          600: "#475569",
          primary: "#0A1A3A",
          secondary: "#475569",
        },
        mist: {
          50: "#F5F7FA",
        },
      },
      fontFamily: {
        display: ["var(--font-unbounded)", "system-ui", "sans-serif"],
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        glass: "0 16px 40px -12px rgba(10, 26, 58, 0.16)",
        card: "0 4px 20px -4px rgba(10, 26, 58, 0.06)",
        tealGlow: "0 12px 28px -6px rgba(20, 184, 166, 0.42)",
      },
    },
  },
  plugins: [],
};

export default config;
