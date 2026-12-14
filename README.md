# PocketUni (iPhone)

A teaching day in one app. (Earlier versions were called Quiz Checker; the project keeps that name on GitHub.)

Scan a filled answer key, scan the stack of student sheets, and get marks by section and quiz.
Import a teachers' timetable PDF to see your classes, a countdown to the next one, and who is free.
Mark attendance on your university's SAP page with a phone-sized screen.
Let students mark themselves present by scanning a QR code in class, then fill SAP from the result.
Collect quizzes from students' own phones, check them on your computer and keep only three sample sheets.
Scanning quizzes yourself and the timetable run entirely on the phone. SAP attendance talks only to your university.
QR attendance and collecting quizzes need a free Cloudflare account for the page the students open. No AI subscription.

- **Part 1:** put the app on GitHub (once)
- **Part 2:** build it (about 10 minutes, on GitHub's Mac)
- **Part 3:** install it on your iPhone
- **Part 4:** mark a quiz
- **Part 5:** use the timetable
- **Part 6:** mark attendance
- **Part 7:** QR attendance
- **Part 8:** quizzes students send from their phones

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

## Updating to a new version

Upload the changed files into the same folders on GitHub, wait for the build, and install the new `.ipa` with the same
Apple ID **over** the old app. Your classes, marks and timetable stay.

Upload whole folders so that new ones arrive too. To check which version is installed, tap the gear at the top left of
any first screen and look at the bottom of **Settings**.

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
6. Open PocketUni.

### The 7 day limit

With a free Apple ID the app stops opening after 7 days until it is signed again.

- Turn on Sideloadly's automatic refresh, and keep the PC on the same Wi-Fi now and then, or
- run Sideloadly again with the same `.ipa` and the same Apple ID, or
- use SideStore (docs.sidestore.io), which refreshes on the phone itself after a one-time setup with a computer.

**Install over the existing app. Never delete it first**: deleting it deletes your marks. Use
**Settings > Back up** regularly. **Settings** is the gear at the top left of every first screen in Marking, Timetable
and Attendance. A free Apple ID also allows only 3 sideloaded apps at once.

## Part 4. Mark a quiz

1. **Classes > +** to create a class. Open it, then **... > Paste class list** and paste `roll number, name`, one student
   per line. Optional, but it makes name reading far more reliable.
2. **New quiz**. Defaults: 15 boxes, A to D, 1 mark each, written part out of 15. Change the defaults in **Settings**.
3. **Key > Set answer key > Scan a filled-in sheet** (a sheet with the right letters written in), or tap the letters.
4. **Scan sheets** and point the camera at each page; it captures and flattens them itself. Press **Save** when the stack
   is done. Do about 20 pages per batch.
5. Tap **Check them now**. Yellow boxes were unclear: tap one to see the handwriting large and pick the letter. Add the
   written part marks, then **Looks good, next**. Swipe sideways to move between students.
6. Quiz **... > Export marks** gives a spreadsheet file (CSV) that opens in Excel, Numbers or Google Sheets. A class's
   **Gradebook** tab exports all its quizzes at once.

The **Quizzes** tab lists every quiz, newest first. Swipe a row left to delete it. Swipe from the left edge to go back.
**Settings > Add sample data** fills the app with made-up classes to explore, and removes them again.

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

## Part 5. Use the timetable

Switch between **Marking**, **Timetable** and **Attendance** at the top of the screen.

1. On **Today**, press **Import a PDF** and choose the timetable (Files, iCloud Drive or a download). Then pick your
   name, or your class if you are a student.
2. **Today** shows the class now or next with a countdown, the rest of the day, and the week at a glance. Turn on
   **Remind me before class** and allow notifications. Reminders repeat weekly and arrive with the app closed.
3. **My week** shows each day, or the whole week as a grid. The share button sends it as text or makes a calendar file.
4. **Who's free** lists free teachers, rooms or classes for any day and time. **Find a time for everyone** shows the
   shared gaps of several people or classes, with the empty rooms.
5. **Browse** opens the week of any teacher, class, room or subject.
6. **Manage** imports a new version, adds or corrects lessons, lists double bookings and removes the timetable.

What it can read: a text PDF exported from aSc Timetables with one page for each teacher, days down the side and lecture
times across the top. Each page's printed totals are checked on import. Scanned or photographed timetables, and class or
room layouts, are not read.

"Free" only means no lesson in the files you imported. People and rooms used by departments that are not in those files
may look free when they are not. Reminders do not know about holidays: turn them off during breaks.

## Part 6. Mark attendance

This works with SAP's **Mark Attendance** page: a table of your classes, then a calendar and an **Absence Reason** list
for each student. The app shows that real page inside itself, then reads it and presses its buttons for you.

1. Open **Attendance** at the top. Paste the address of your attendance page (copy it from the browser on your computer
   and send it to your phone). This is asked once.
2. Press **Open sign-in page** and sign in on the university's page. If SAP lands on its home page, the app opens Mark
   Attendance from there. The page is shown small, as on a computer: pinch to zoom.
3. **Choose a class** from the app's list. The app selects it in SAP and presses Continue. This can take a while.
4. Tap a red date, or a class under **To mark**. Everyone starts as SAP has them. Tap the students who are absent.
5. Press **Save**, check the list, leave **Attendance completed** on or turn it off, then **Save to SAP**.
6. With **Check on SAP before saving** on (the default), SAP's page appears with your marks entered but not saved. Look,
   then press **Save** in the bar at the top. Do not use SAP's own Save button here.

The app says **Saved and checked in SAP** only after SAP shows its own "Data Saved Successfully" message and the marks
read back as you chose them. Anything else is reported as not saved or not confirmed.

- **The first few times, check the class on your computer as well.** This was built from recordings of one SAP system
  and tested against a stand-in, not against the live server.
- To use another class, tap the class name at the top. **Reload SAP** fetches changes made elsewhere.
- **"User ... is maintaining the attendance"** is SAP holding the class for whoever opened it. Close it on the computer
  before marking on the phone, and sign out in the app before going back to the computer. A session that was not signed
  out can hold the class until SAP ends it.
- If the app cannot do a step, use **Choose on SAP** and do it on SAP's page. The app takes over when the calendar shows.
- For another year or session, use **Choose on the SAP page**.
- You sign in again after the app has been closed. Your password is typed into the university's page and is not stored by
  the app. Student names and numbers read from SAP are saved on the phone (and in backups) only when you add your
  classes (below) or use a class list for QR attendance. Reports never include them.
- If something fails, press **Share a report** and send that text with a description of what was on screen.

### Add every class and its students

1. In **Attendance**, sign in, then tap **Get every class's students**. The same button is under **QR attendance** and
   under **Classes** in Marking.
2. The app opens each class in SAP's list, picks one of its dates and reads the students. It changes nothing on SAP and
   closes each class again. This takes a while; keep the app open. **Stop** keeps what has been read.
3. Check where each list goes. The app matches SAP's classes to your timetable by course code, section and lab, and
   leaves the unclear ones as new classes. Tap a class to see its students, choose another place or leave it out.
4. Press **Save**. The lists are kept on the phone, added to Marking's classes (unless you switch that off) and sent to
   your class page if the phone is connected.

Run it again whenever students join or leave. A class page list is replaced by SAP's. In Marking, newcomers are added and
nobody is removed. If SAP shows only part of a large class at once, the app says so and leaves that list out. Classes of
another year or session are not read: SAP's list as it first opens is used.

If the app cannot read SAP, use your computer instead (below). It needs no sign-in on the phone.

### Scan a class list from your computer

An extension for Chrome (or Edge) reads the student table on SAP's page and shows it as codes that your phone scans.

Set it up once, on the computer:

1. Unzip `pocketuni-extension.zip` (or copy this project's `extension` folder) to a place where it can stay.
2. Open `chrome://extensions` (in Edge, `edge://extensions`). Turn on **Developer mode**, press **Load unpacked** and
   choose the folder that holds `manifest.json`.
3. Press the puzzle-piece button beside the address bar and pin **PocketUni student list**.

Then, for each class:

1. On the computer, open the class in SAP attendance and pick a date, so that the table of students is on screen.
2. Click the PocketUni button. It shows the class name (change it if you like), the number of students and a code. A
   longer list takes several codes, which change by themselves.
3. In the app, tap **Scan a list from your computer** (under Attendance, QR attendance, or Marking's classes) and hold
   the camera on the code until every part is in.
4. Check which class the list belongs to, **Scan another class** if you want more, then **Save**. Saving does the same
   as in step 4 above.

- If SAP shows only part of a long class, the extension and the app both say how many are missing. Scroll SAP's table
  down, click the button again (it adds to what it has), and scan once more.
- **Copy as text** copies the list, to paste into a spreadsheet or under **Setup** on the class page.
- The extension can see a page only when you click its button, only reads it, and sends nothing anywhere. It keeps what
  it read until Chrome is closed.
- The codes hold student names and numbers. Do not show them on the projector.

## Part 7. QR attendance

Students scan a changing QR code on the classroom screen. When you stop, the screen shows a closing code. Your phone
scans it and fills the absences into SAP for you to check and save.

The screen and the students' phones use a small **class page** that runs on Cloudflare's free plan. The classroom
computer, the students and your phone (for sending lists) need internet.

### Set up the class page (once)

1. Upload the project to GitHub as usual, including the `cloudflare` folder.
2. Make a free account at dash.cloudflare.com and verify your email.
3. Open **Workers & Pages**, choose **Create application**, then connect **GitHub** and pick the `quiz-checker`
   repository. If asked first, choose your `workers.dev` name; it becomes part of the address.
4. In the settings before deploying:
   - Project (Worker) name: `qr-attendance`. It must be exactly this.
   - Root directory (may be under advanced settings): the folder that holds `wrangler.jsonc`. If you uploaded the
     project inside two folders, that is `quiz-checker/quiz-checker/cloudflare`; otherwise `cloudflare`.
   - Build command: leave empty. Deploy command: `npx wrangler deploy`.
5. Press **Save and Deploy** and wait for it to finish.
6. Open the Worker, then **Settings > Variables and Secrets > Add**. Type **Secret**, name `TEACHER_PASSCODE`, value: a
   passcode of at least 8 characters that students cannot guess. Press **Deploy**.
7. Open the Worker's address (it looks like `https://qr-attendance.yourname.workers.dev`) on the **school Wi-Fi** and
   sign in. Try it on a phone on the same Wi-Fi too, in case the school blocks the address.

Later uploads to GitHub update the class page by themselves.

### Connect your phone (once)

1. On the computer, sign in to the class page and choose **Connect phone**.
2. In the app: **Attendance > QR attendance > Scan the computer's code**, then **Connect**.
3. Both screens show the same two-digit number. Press **Allow** on the computer.

Nothing is typed, and the passcode is not in the code. A code works once, for three minutes. If your screen is on the
projector and another phone scans first, your phone says the code was already scanned: press **Don't allow**. Only allow
a number that your own phone is showing. Typing the address and passcode in the app still works.

### Add your classes (once a semester)

- On the class page, **Upload timetable**, choose the teachers' PDF and your name. Or, in the app: **Attendance > QR
  attendance > Send my timetable**.
- Each class needs a student list, one of these ways:
  - In the app, **Scan a list from your computer**, or **Get every class's students** from SAP (see Part 6 for both).
    These are the best ways: they also remember which SAP class each one is. If the class page has no week yet, your
    timetable is sent with the lists.
  - For one class, open it in SAP attendance, open any date, and tap **Use this list for QR attendance** at the bottom.
  - On the class page, open **Classes**, then the class, and paste the list under **Setup** (rows from a spreadsheet
    work).
  - In the app, **Classes and student lists**, use a list from Marking.

### Every class

1. Open the class page on the classroom computer and sign in. **Today** shows the class that is on or coming next. Press
   **Start attendance**.
2. Students scan the code with their phone camera and tap **I'm here**. The first time, they type their student or
   registration number and confirm their name; that phone is then theirs. Each name appears on the screen with the time
   of the scan, newest first.
3. **Not yet** lists who is missing. Press **Mark present** for someone without a phone, or the cross beside a name
   (twice) to remove it.
4. **Stop and show code**.
5. In the app: **Attendance > QR attendance > Scan closing code**. The result lists who did not check in first, then who
   did. Tap a student to switch between **Present** and **Absent**.
6. Tap **Mark in SAP** at the bottom. Check the marks on the next screen and save.

Marks you change on the phone, here or on the SAP screen before saving, are kept when you scan the code again. If the phone is connected to the class page, they
are sent there too (straight away, or with **Get results** if you were offline). A result you change after saving to SAP
shows **Not in SAP** until you save it again.

The closing code names the absent students as well as the present ones, so the app can list them without a connection. It
needs this version of the class page. Names come from the class list: connect the app to the class page, or send the list
from the phone. For a very large class the code only carries who was present, and the phone needs the list to show who
was not.

Sign out of the class page on a shared computer.

### The rest of the class page

- **Today** lists the day's classes as upcoming, starting soon, on now, taken (with how many came) or not taken, plus
  the week, and what is left to finish.
- A class that did not happen (a holiday, say): press **Not held** and it stops counting as not taken.
- **Classes** shows each class's attendance. Open one to see how often each student has come, to sort by lowest
  attendance, or to see past classes.
- **History** lists all attendance, with filters for **Not in SAP** and **Not taken**. Open an entry to see who was
  present and when, correct marks, show the closing code again or download a spreadsheet.
- **In SAP** is ticked by app version 4.1 or later after it saves to SAP (if the phone was offline, **Get results** in
  the app sends the tick). You can also press **I've entered it in SAP** on the class page. Changing a mark removes the
  tick.
- Classes count as not taken only from the day of your first attendance.

### What it protects against, and what it doesn't

The code changes every 10 seconds and each phone is tied to one student number, so a photo of the code goes stale fast
and one phone cannot mark two registered students. It cannot know that the person holding the phone is its owner, or
that a code was not passed on live over a video call. Glance at the count against the room. If a student changes phone,
or someone registered the wrong number, open the class on the class page and press **Reset phone** beside their name.

### What is stored where

The class page keeps your class names, times, student names and numbers, attendance (for about 200 days) and a scrambled
id for each registered phone, in your own Cloudflare account. For quizzes sent there (Part 8) it also keeps answer keys,
answers, marks and photos of sheets. Ask whether your university allows that. Delete a class there to remove its list,
attendance and quizzes.

## Part 8. Quizzes students send from their phones

> **Best, average and worst.** Every quiz with marked, scanned sheets shows its best, average and worst sheet on the quiz screen, with **Save the three as a PDF**. The PDF has one page per picture, each headed with the quiz, class and mark. For a quiz sent to the class page, the three are the ones you finalized there, and their pictures are fetched when you make the PDF.

> **Weightage.** In a quiz's settings, **Counts for** scales every total to the marks the quiz is worth in your course, for example a 20-box quiz that counts for 5 marks. Boxes are still marked one by one, and the total, the class results and the files you save are scaled. Leave it at 0 to keep marks as marked. For quizzes you made earlier, open each one's settings and set it, or turn on **Use for every quiz in this class**. Class page quizzes pick the change up automatically.

Students photograph their own sheets. Your computer reads them, you check and finalize, and only the best, average and
worst sheets keep their photos. This uses the class page from Part 7: set it up, connect your phone and add the class's
student list first.

### Collect in class

1. In the app, make the quiz and set its answer key as usual (Part 4).
2. Open the quiz and tap **Collect from students**. Choose the class on your class page and how many pages a sheet has,
   then **Send to class page**.
3. On the classroom computer, open the class page, choose **Quizzes** and the quiz, then **Collect from students**.
   (You can also start from the app and open the same screen on the computer.) The code goes on the projector.
4. Students scan it, confirm their name and photograph each page, then **Send my sheet**. Their phone asks for another
   photo if it cannot find the answer table. The projector shows who has and has not sent, never photos or marks.
5. Press **Close now** when everyone is done. **Add a minute** gives more time.

**Keep the class page open on the computer** until the sheets are read: the computer's browser does the reading.

Each student sends once. If a photo is wrong, open that sheet and press **Remove this sheet** so it can be sent again.
Keep collecting the paper sheets too, and spot check a few against the photos.

### Someone who could not send

In the app, open the quiz, tap **Not sent** (or **Scan a missing one**), tap the student, and scan their sheet. Check
it and press **Save to class page**. It is stored under their name and the pictures leave your phone. Without a
connection the sheet waits on the phone, with a button on the quiz to send it later.

### Check, finalize, release

1. On the computer, open the quiz and press **Check sheets**. Confirm the answers marked unsure and enter the written
   marks, then **Save and next**. Look at the name line on each photo: it should be that student's own sheet.
2. Press **Finalize**. The page suggests the best sheet, the worst, and the one closest to the class average; change any
   of them. The other photos are deleted **7 days later** (when the class page is next used after that). Everyone's
   answers and marks are kept.
3. **Release marks to students** if you want them to see their own score, by scanning the code shown there. They never
   see the answer key or anyone else's marks.
4. **Kept sheets as PDF** downloads the three samples. **Spreadsheet** downloads everyone's marks.

### On your phone

**Get results** on a quiz fetches everyone's answers and marks, which also fill the class's gradebook. Marks fetched
from the class page are changed on the computer. After finalizing, **Kept sheets** shows the three samples; **Save their
pictures on this phone** keeps them for use without a connection. No other photo is ever saved on the phone.

A late sheet can still be scanned after finalizing and can replace one of the kept three, but photos already deleted
cannot be brought back.

### Good to know

- Reading from a phone photo is less exact than a flat scan. In tests with made-up photos about 95 boxes in 100 were
  read correctly and about 1 in 10 was marked for you to check; a few in a thousand were wrong without being marked.
  Look at the photo when a mark matters.
- An identical photo sent by two students is flagged. A different photo of somebody else's sheet is not, so look at the
  name line.
- Deleting a class on the class page deletes its quizzes too. Deleting a quiz in the app leaves the class page's copy.

## For developers

```
npm ci
npm test
npm run dev     # screens in a desktop browser (no camera or text recognition there)
```

- `src/core` finds the grid, reads letters, matches names, computes marks. `src/ui` holds the screens.
- `src/core/timetable*.ts` reads the timetable layout and answers questions about it; `src/tt` loads PDFs (pdf.js) and
  schedules reminders.
- `plugins/sheet-scanner` is the Swift code (Apple document camera and Vision text recognition).
- `src/att` drives the SAP page: `driver.js` runs inside it, `portal.ts` does the steps and checks, `session.ts` holds
  what is on screen. `plugins/portal-view` is the Swift code for the second web view.
- `extension/` is the browser extension, loaded as it is: `read.js` reads the table, `codes.js` writes the codes
  (`src/core/listcode.ts` reads them; tested together by `tests/listcode.test.ts`). `qrcode.js` is the same library as
  the class page's.
- `cloudflare/` is the class page: `src/app.js` holds its rules (tested by `tests/classpage.test.ts`) and
  `src/quiz.js` the quiz ones (`tests/quizpage.test.ts`); `public/` its screens (`plan.js` decides what is upcoming, taken or not taken; tested by `tests/plan.test.ts`). The Inter font in
  `public/fonts` is under the SIL Open Font License. `npm run build:web` rebuilds `public/lib` after changing the timetable reader. `src/core/qr.ts` is shared by
  the app and the page; `src/qr` and `src/ui/att/Qr.tsx` are the app's side. Try it locally with
  `cd cloudflare && npm ci && npm run dev` and a `.dev.vars` file holding `TEACHER_PASSCODE=...`.
- `src/core/flatten.ts` and `photoread.ts` read a sheet photographed by hand (`tests/photo.test.ts`); `src/web/*-worker.ts`
  run them in the student's and teacher's browsers (`npm run build:web`). `src/core/online.ts` and `src/quiz` are the
  app's side of quizzes on the class page (`tests/online.test.ts`).
- `training/train.py` retrains the letter model on EMNIST Letters (Cohen, Afshar, Tapson, van Schaik, 2017).
