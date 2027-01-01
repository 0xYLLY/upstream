# Upstream Brand Assets

Clean editable vector assets and UI tokens for **Upstream** (direction `1C.6`).

## Files

| File                         | Purpose                            | Notes                                                         |
| ---------------------------- | ---------------------------------- | ------------------------------------------------------------- |
| `assets/icon.svg`            | Primary mark (`64×64`)             | Illustrated leaping salmon on transparent background          |
| `assets/favicon.svg`         | Small-size mark (`16–32px`)        | Simplified 4-shape silhouette for tabs and compact chrome     |
| `assets/icon-mono-dark.svg`  | Monochrome mark (dark surfaces)    | Explicit `#F8FAFC` ink; identical silhouette to `favicon.svg` |
| `assets/icon-mono-light.svg` | Monochrome mark (light surfaces)   | Explicit `#0F172A` ink; identical silhouette to `favicon.svg` |
| `assets/lockup-dark.svg`     | Horizontal lockup (dark surfaces)  | Primary mark + font-independent `#F8FAFC` `Upstream` wordmark |
| `assets/lockup-light.svg`    | Horizontal lockup (light surfaces) | Primary mark + font-independent `#0F172A` `Upstream` wordmark |
| `assets/banner-dark.svg`     | README banner (`1200×360`, dark)   | Layered deep-navy gorge & twin emerald/sky waterfall          |
| `assets/banner-light.svg`    | README banner (`1200×360`, light)  | Layered cool-slate gorge & twin emerald/sky waterfall         |
| `assets/social-preview.svg`  | Open Graph source (`1280×640`)     | Layered vector source for social cards                        |
| `assets/social-preview.png`  | Open Graph raster (`1280×640`)     | Exported directly from `assets/social-preview.svg`            |
| `logo.png`                   | Repository avatar (`512×512`)      | Transparent PNG exported directly from `assets/icon.svg`      |
| `assets/brand-tokens.css`    | Dashboard UI tokens                | Light & dark `color-scheme` CSS custom properties             |

## Typography

- **Wordmark (`Upstream`):** **Plus Jakarta Sans Bold (700)** at `-0.025em` tracking, converted to font-independent SVG `<path>` outlines in all lockups, banners, and social cards.
- **License:** SIL Open Font License 1.1 (OFL-1.1).

## Color system

Coral/salmon is reserved for the leaping salmon mark and primary `Start` actions so service states remain visually distinct:

| Role              | Light     | Dark      |
| ----------------- | --------- | --------- |
| Canvas            | `#F4F6FA` | `#0E1525` |
| Surface           | `#FFFFFF` | `#131D32` |
| Primary Ink       | `#0F172A` | `#F1F5F9` |
| Brand / Start CTA | `#E11D48` | `#FB7185` |
| Local (Active)    | `#047857` | `#34D399` |
| Dev Fallback      | `#0369A1` | `#38BDF8` |
| Error / Exited    | `#B91C1C` | `#FCA5A5` |

## README banner integration

Use GitHub's pure-Markdown theme fragments to switch banners automatically:

```markdown
![Upstream](assets/banner-dark.svg#gh-dark-mode-only)
![Upstream](assets/banner-light.svg#gh-light-mode-only)
```

> **Preview note:** GitHub hides the non-matching fragment cleanly; local Markdown previewers that ignore `#gh-*-mode-only` will display both banners stacked.
