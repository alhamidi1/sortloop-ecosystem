/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: {
          DEFAULT: '#174F46',
          dark: '#103831',
          light: '#E6EFEA',
        },
        mineral: '#F3F6F3',
        ink: '#20372F',
        muted: '#586B63',
        peach: '#E3AB87',
        line: '#D8E2DB',
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', '"Trebuchet MS"', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
