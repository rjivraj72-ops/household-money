# Household Money

A family finance app for computer and phone. It runs on GitHub Pages and keeps its data in a Google Sheet through a Google Apps Script web app, the same way as Granola Kid Finance.

With the `API` line in `index.html` empty, the page shows invented data. Use that to try it out.

## Set it up (about 20 minutes)

**Do steps 1 to 5 signed in to the Google account that should own the family's data.** Whoever owns that account can always open the Sheet.

1. Create a new Google Sheet called **Household Money**. Don't share it.
2. Open **Extensions → Apps Script**. Delete what's there and paste in everything from `backend/Code.gs`. Save.
3. Open **Project Settings (gear) → Script Properties** and add `FAMILY_PASSPHRASE`. Use at least 12 characters, such as four random words. Don't reuse a password.
4. Back in the editor, choose **setup** in the function menu and press **Run**. Approve the permissions Google asks for. The Sheet now has Transactions, Learned and Settings tabs.
5. Choose **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Deploy, then copy the address ending in `/exec`. "Anyone" lets the page reach the script. Nothing is returned without the passphrase.
6. In `index.html`, find `const API="";` near the top of the main script and paste the address between the quotes.
7. Publish the repo with **Settings → Pages → Deploy from a branch → main**.
8. Open the page, enter the passphrase and add the bank file.

On an iPhone, open the page in Safari and choose **Share → Add to Home Screen**.

### Ask tab (optional)

Add a Script Property called `ANTHROPIC_API_KEY`, with a key from https://console.anthropic.com. Questions are charged to that key. `ASK_DAILY_LIMIT` caps the requests per day (100 unless you change it), and one question usually takes two or more. `ASK_MODEL` changes the Claude model. Google will ask you to approve connecting to an external service: run **setup** again if it doesn't.

## Each month

Download all available transactions from the bank as CSV, then use **Add file**. Anything already saved is skipped. Delete the downloaded file afterwards.

Between files, **Add file → From an RBC screenshot** compares a screenshot of one account's transaction list with the app, adds what's missing and checks the balance. It uses the same `ANTHROPIC_API_KEY` as Ask. When the bank file arrives, its rows replace the ones read from screenshots.

## Privacy

- **Never put bank files, the passphrase or an API key in this repo.** GitHub Pages files are public. `.gitignore` blocks CSV files, and the checks fail if one gets in.
- Everyone with the passphrase sees and can change everything.
- Only the last four digits of account numbers are saved.
- Ten wrong passphrases pause sign-in for 15 minutes, for everyone.
- To sign out every device, change the passphrase or run **signOutEveryone** in Apps Script.
- To undo a bigger mistake, use **File → Version history** in the Sheet, then refresh the app.

## Making changes

1. Work on a branch, and run `node scripts/check.mjs` before you push.
2. If you change `backend/Code.gs`, paste it into Apps Script, then use **Deploy → Manage deployments → pencil → New version**. Don't use "New deployment", because that changes the address.

## PIN on each device

Sign in once with the family passphrase, leave **This is my own device** ticked, then choose a 6-digit PIN. After that the device opens with the PIN.

- Each device has its own PIN. It is never sent to the server or stored as text.
- After 5 wrong PINs, the device needs the passphrase again.
- The passphrase is also needed every 30 days, and after `FAMILY_PASSPHRASE` changes or `signOutEveryone` runs.
- On a shared computer, untick the box. The sign-in ends when the tab closes.
