/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          dark: '#09090f',
          surface: '#111118',
          gold: '#f59e0b',
          accent: '#818cf8',
        }
      },
      fontFamily: {
        heading: ['Outfit', 'sans-serif'],
        sans: ['Plus Jakarta Sans', 'sans-serif'],
      },
      opacity: {
        8: '0.08',
        12: '0.12',
        15: '0.15',
      },
    },
  },
  plugins: [],
}
