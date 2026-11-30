# Self-hosted fonts

Latin subsets of the variable fonts the app uses, loaded with `next/font/local`
in `app/layout.tsx` so production builds don't need to reach Google Fonts.

| File | Family | Weights | License |
| --- | --- | --- | --- |
| `jetbrains-mono-latin.woff2` | JetBrains Mono | 100 to 800 | SIL Open Font License 1.1 |
| `space-grotesk-latin.woff2` | Space Grotesk | 500 to 700 | SIL Open Font License 1.1 |
| `ibm-plex-sans-latin.woff2` | IBM Plex Sans | 400 to 600 | SIL Open Font License 1.1 |

Downloaded from Google Fonts (fonts.gstatic.com) on 2026-11-30.

The folder name starts with an underscore so the App Router treats it as private
and the middleware coverage test does not read it as a page section.
