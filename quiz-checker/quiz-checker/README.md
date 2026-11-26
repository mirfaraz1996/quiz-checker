# Quiz Checker (iPhone)

Scan a filled answer key, scan the stack of student sheets, and get marks by section and quiz.
Everything runs on the phone. No server, no account, no AI subscription.

- **Part 1:** put the app on GitHub (once)
- **Part 2:** build it (about 10 minutes, on GitHub's Mac)
- **Part 3:** install it on your iPhone
- **Part 4:** mark a quiz

## Part 1. Put the code on GitHub

1. Unzip `quiz-checker.zip` on your PC. It is tiny; do **not** install anything from it.
2. Sign in at github.com, then **New repository**. Name it `quiz-checker`, tick **Add a README file**, create it.
3. In the repository choose **Add file > Upload files**.
4. Open the unzipped `quiz-checker` folder, select **everything inside it** (including the `.github` folder) and drag it
   onto the page. Press **Commit changes**.
5. Check that the file list shows a `.github` folder. If it does not (Macs hide it), choose **Add file > Create new
   file**, type `.github/workflows/build.yml` as the name, paste in the contents of that file, and commit.

Public or private: a **public** repository builds for free. A **private** one uses your monthly free allowance, and Mac
time is expensive there, roughly 20 or more builds a month. The code holds no student data either way, but never upload
quizzes or mark files to a public repository.

## Part 2. Build the app

1. Open the **Actions** tab. The upload starts a build by itself. If nothing is running, pick **Build iPhone app**,
   then **Run workflow**.
2. Wait for the green tick.
3. Open that run, scroll to **Artifacts**, download **QuizChecker-ipa** and unzip it. You now have `QuizChecker.ipa`.

If the run turns red, open it. The summary page lists the compile errors. Copy them into the chat with Claude and ask
for a fix.

## Part 3. Install on your iPhone

Using Sideloadly (sideloadly.io) on Windows or Mac:

1. On Windows, install iTunes and iCloud **from Apple's website** (Sideloadly links to them). Remove the Microsoft
   Store versions first if you have them.
2. Install Sideloadly. Connect the iPhone by cable and tap **Trust** on the phone.
3. Drag `QuizChecker.ipa` into Sideloadly, enter your Apple ID and press **Start**. Your password is given to
   Sideloadly, a third-party tool; if that bothers you, create a separate Apple ID just for this.
4. On the iPhone: **Settings > Privacy & Security > Developer Mode**, turn it on and restart. (The switch appears only
   after a sideload has been attempted.)
5. **Settings > General > VPN & Device Management**, tap your Apple ID and **Trust** it.
6. Open Quiz Checker.

### The 7 day limit

With a free Apple ID the app stops opening after 7 days until it is signed again.

- Turn on Sideloadly's automatic refresh, and keep the PC on the same Wi-Fi now and then, or
- run Sideloadly again with the same `.ipa` and the same Apple ID, or
- use SideStore (docs.sidestore.io), which refreshes on the phone itself after a one-time setup with a computer.

**Install over the existing app. Never delete it first**: deleting it deletes your marks. Use **Save backup** on the
home screen regularly. A free Apple ID also allows only 3 sideloaded apps at once.

## Part 4. Mark a quiz

1. **New section**. Open **Class list** and paste `roll number, name`, one student per line. Optional, but it makes
   name reading far more reliable.
2. **New quiz**. Defaults: 15 boxes, A to D, 1 mark each, written part out of 15.
3. **Answer key > Scan key sheet** (a blank sheet with the right letters written in). Check the letters, **Save key**.
4. **Scan student sheets**. Point the camera at each page; it captures and flattens them itself. Press **Save** when the
   stack is done. Do about 20 pages per batch.
5. Open sheets marked in yellow. Each box shows the handwriting above the letter the app read. Tap a box to change it,
   type the written part marks, then **Done, next sheet**.
6. **Export results (CSV)** opens in Excel, Numbers or Google Sheets.

### Getting accurate reading

- Ask students to write one **capital** letter in each box. Lower case "d" and "a" are the usual confusion.
- To change an answer, strike it out heavily; a box with two marks is best checked by you.
- Scan flat, in good light, with the whole table visible.
- Use a dark pen where possible. Very light pencil may be read as blank.
- Always glance through the letters before publishing marks. The app can be wrong without flagging it.

### What it does and does not do

- Reads the lettered boxes. The table must have a row of question numbers above each row of empty boxes, like your
  sheet. Other layouts are not supported yet.
- Reads name and roll number with Apple's text recognition, from a line labelled `Name:` and `Roll No:`.
  Handwritten names will sometimes be wrong; the name line is shown so you can fix them.
- Does **not** mark written answers or diagrams. You type that number.

## For developers

```
npm ci
npm test
npm run dev     # screens in a desktop browser (no camera or text recognition there)
```

- `src/core` finds the grid, reads letters, matches names, computes marks. `src/ui` holds the screens.
- `plugins/sheet-scanner` is the Swift code (Apple document camera and Vision text recognition).
- `training/train.py` retrains the letter model on EMNIST Letters (Cohen, Afshar, Tapson, van Schaik, 2017).
