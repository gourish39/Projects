# Dance coach

A web page for two people learning a dance from their own rehearsal video. It loops each part in slow
motion with counts, mirror view and body outlines, scores how closely the two dancers match, and
compares later practice videos with the first one. Either dancer can also practise and be scored alone,
against the partner from the first rehearsal. New videos are read inside the browser.

- `index.html`, `app.js`: the page
- `engine.js`: scoring, advice and lining up recordings by music (`node --test` checks it)
- `private/` (not in git): `dance.json` (parts and notes), `track.json` (body points),
  `music.json` (sound picture for lining up), and the rehearsal video
- `vendor/` (not in git): MediaPipe Tasks Vision 0.10.14 and the pose model. Without it the page
  loads them from jsDelivr and Google

Serve the folder with any static server. The page needs the files in `private/`.
