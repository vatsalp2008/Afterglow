# Fonts

The studio's two typefaces, served with the app rather than loaded from Google at runtime: a third-party stylesheet would block the first paint, and every visit would reach Google.

| File                              | Typeface                                                                  | Axes                               | License                                                   |
| --------------------------------- | ------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| `bricolage-grotesque-latin.woff2` | [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), display | optical size 12–96, weight 400–700 | SIL Open Font License 1.1 (`OFL-bricolage-grotesque.txt`) |
| `ibm-plex-sans-latin.woff2`       | [IBM Plex Sans](https://github.com/IBM/plex), interface text              | weight 400–600 used                | SIL Open Font License 1.1 (`OFL-ibm-plex-sans.txt`)       |

Both are Google Fonts' variable builds (Bricolage Grotesque v9, IBM Plex Sans v23), Latin subset, unchanged. `../fonts.css` declares them with the same Latin `unicode-range` Google uses; other characters fall back to the system font.
