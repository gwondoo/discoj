# Agent notes

- Discord Activity UI (`activity/`): read [activity/DESIGN.md](activity/DESIGN.md)
  before changing screens, assets, colors or time-of-day behavior, and update it with
  your change. DESIGN.md describes the current UI. [activity/DESIGN-v2.md](activity/DESIGN-v2.md)
  records the redesign plan, including work still pending. Time-of-day ranges live only in `skyAt()` in
  `activity/src/components/DjBooth.tsx` (morning 09–11, day 11–14, evening 14–16,
  night 16–09).
- Activity build: `cd activity && npm ci && npm run build`.
- Tests: `node --test tests/activity-*.test.mjs tests/extension*.test.cjs`, `.venv/bin/python -m unittest discover -s tests`.
- Character and scenery images are Nintendo assets for internal use only; never publish them.
