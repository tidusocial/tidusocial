# Profile cards

Edit `profile/config.json` to update the profile. The role uses the example from the request, and the stack is marked as a draft. Replace the About prompts, project placeholders and missing social URLs with your details. Set `stackIsDraft` to `false` when your stack is ready.

The brand gold stops come from the homepage's `--b1`, `--b2` and `--b3` variables. The card backgrounds and text follow its neutral light and dark theme tokens. Additional shades provide contrast for the portrait and square grids.

The supplied portrait lives at `profile/avatar.jpg`. To replace it, update `photo.path` and the square crop in image pixels. The crop should frame the face. The renderer samples it into a 40 × 40 grid.

Project and social cards become links when their URLs are configured. The email value can be an address or a `mailto:` URL. Use HTTPS for other links.

## Local commands

Use Node.js 22 or later.

```sh
npm ci
npm run fetch
npm run render
npm run check
npm run preview
```

Set `GITHUB_TOKEN` in the environment before fetching real activity. With no token, fetch exits successfully and the renderer uses existing data or labeled sample data. The preview is available at http://127.0.0.1:4173.

The workflow runs daily, on manual dispatch, and after changes to `profile/` other than generated cards, preview and data. It uses the built-in token to fetch public profile data and commits generated changes on the current branch. Enable GitHub Actions write access if repository settings restrict it.

Commit and PR/issue counts cover the last 365 days. Stars and repository counts cover owned public repositories. Language sizes exclude forks. Streaks are calculated from the displayed 365-day calendar and can be shorter than an all-time streak.
