# Deployment

The site is fully static and has no build step. `frontend/` contains the demo (`index.html`), project docs (`project.html`), presentation (`presentation.html`), local Bootstrap CSS, styles, JS modules and tests.

## GitHub Pages (automatic)

`.github/workflows/pages.yml` deploys the `frontend/` directory on every push to `main` that touches `frontend/` (and can be run manually via **Actions → Deploy static site to GitHub Pages → Run workflow**).

One-time setup in the GitHub repository:

1. **Settings → Pages → Build and deployment → Source:** select **GitHub Actions**.
2. Ensure **Settings → Actions → General → Workflow permissions** allows reading repository contents and requesting an OIDC token (the default `GITHUB_TOKEN` permissions declared in the workflow are sufficient).
3. Push to `main`. The deployed URL is `https://<username>.github.io/<repository>/` (or your custom domain if configured).

`frontend/.nojekyll` disables Jekyll processing so all files are served verbatim.

## Local preview

From the project root:

```bash
npm start
# serves frontend/ at http://localhost:8000
```

Open `http://localhost:8000/index.html`, `/project.html`, or `/presentation.html`. Opening `frontend/index.html` directly from disk also works (Bootstrap is vendored locally); the only external requests are optional Google Fonts, with system-font fallbacks.

## PDF of the presentation

Open `frontend/presentation.html` in a browser and use **Print → Save as PDF** (landscape recommended). The print stylesheet expands all slides, one per page, and hides the navigation bar.

## Notes

- The Python analysis is not part of the static site; run it locally with `.venv` as described in `README.md` and `docs/RESULTS.md`.
- Generated charts and CSVs in `simulation/results/` are gitignored; to publish them, copy selected files into `frontend/assets/results/` and link them from `frontend/project.html`, keeping large or restricted data out of Git.
- The optional Google Fonts link is allowed by the page's Content-Security-Policy (`style-src` and `font-src` allowlist); without internet access the pages fall back to system sans/monospace fonts.
