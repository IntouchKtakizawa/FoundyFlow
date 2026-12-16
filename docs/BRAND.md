# FoundyFlow brand assets

The mark is a rounded **F**. Its top arm leans forward and its middle arm is an arrow, so it reads as money moving forward through an organised ledger. It is flat, uses two colours and has no gradients.

| File | Use |
| --- | --- |
| `foundyflow-icon.svg` | App icon and favicon source: an orange tile (`#fb633e`) with an ink glyph (`#201f22`). |
| `foundyflow-icon-dark.svg` | The icon on dark surfaces: an ink tile with an orange glyph. |
| `foundyflow-glyph.svg` | The glyph alone, in orange, for use without the tile. |
| `foundyflow-logo-light.svg` | The primary logo with the wordmark, for light backgrounds. |
| `foundyflow-logo-dark.svg` | The primary logo with the wordmark, for dark backgrounds. |

- **Wordmark font:** the wordmark is set in Helvetica Neue, the DevFoundy display face. Outline the text before you send it to print.
- **PNG icons:** run `npm run icons` to regenerate the PNG icons in `public/icons/` from `public/brand/foundyflow-icon.svg`.
- **In the app:** the mark is the inline `<LogoMark>` component in `src/components/Logo.tsx`, which keeps the same geometry.
