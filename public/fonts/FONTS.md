# Typefaces

| Role | Face | Licence |
| --- | --- | --- |
| Display (big headlines, the size result) | Chicle, with the liquid filter in index.html | SIL OFL 1.1 (OFL-chicle.txt) |
| Headings, labels, buttons | Anybody, extended width | SIL OFL 1.1 (OFL-anybody.txt) |
| Forms and body text | Anybody at a normal width, so reading text matches the headings | SIL OFL 1.1 (OFL-anybody.txt) |
| Spare, not used now | Hanken Grotesk | SIL OFL 1.1 (OFL-hankengrotesk.txt) |

Chicle stands in for Dripdrop by Set Sail Studios, which is a paid font. With a Dripdrop licence that allows web use:
put `dripdrop.woff2` in this folder (lowercase name; the server serves any `public/fonts/*.woff2`), change the
`src` of "FC Display" at the top of `public/style.css` to `/fonts/dripdrop.woff2`, and drop the `filter:url(#liquid-…)`
lines there, since Dripdrop is already liquid.
