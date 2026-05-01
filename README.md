
# Focus Work

A minimal Chrome Extension (Manifest V3) that blocks selected distracting websites during a focus session and redirects them to a focused landing page.

## Files

- `manifest.json`
- `background.js`
- `popup.html`
- `popup.js`
- `blocked.html`
- `styles.css`

## How to Load in Chrome

1. Open Chrome and go to `chrome://extensions`.
2. Turn on Developer mode.
3. Click Load unpacked.
4. Select the `Focus Work` folder (the project root).

## How It Works


- Add domains such as `youtube.com` in the popup.
- Start a 25-minute focus session.
- While the session is active, matching sites redirect to `blocked.html`.
- When the timer ends, the session stops and blocking is removed.

## Notes

- Site data and timer state are stored in `chrome.storage.local`.
- Duplicate sites are prevented.
- Empty and invalid domains are rejected.
