// The student's side: scan, register the phone once, then tap "I'm here", or
// photograph a quiz sheet and send it. Released marks are shown here too.
// Written without newer syntax, so older phones can use it.
(function () {
  'use strict';
  var app = document.getElementById('app');
  var state = {};

  function el(tag, props) {
    var node = document.createElement(tag);
    for (var key in props || {}) {
      if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), props[key]);
      else if (key === 'class') node.className = props[key];
      else if (props[key] !== false && props[key] != null) node.setAttribute(key, props[key] === true ? '' : props[key]);
    }
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) node.append(arguments[i]);
    return node;
  }

  function show(className) {
    app.className = 'phone ' + (className || '');
    app.textContent = '';
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) app.append(arguments[i]);
  }

  function call(path, body) {
    return fetch('/api/student/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    }).then(
      function (response) {
        return response.json().then(function (data) {
          if (response.ok) return data;
          var error = new Error(data.error);
          error.reason = data.reason;
          throw error;
        });
      },
      function () {
        var error = new Error('No connection. Check your Wi-Fi, then try again.');
        error.reason = 'offline';
        throw error;
      },
    );
  }

  // The same colour for the same class as on the teacher's screen and in the app.
  function hue(text) {
    var n = 7;
    for (var i = 0; i < text.length; i++) n = (n * 31 + text.charCodeAt(i)) % 360;
    return n;
  }

  function avatar(name) {
    var initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(function (p) { return p.charAt(0); }).join('').toUpperCase();
    var node = el('span', { class: 'avatar', 'aria-hidden': 'true' }, initials || '?');
    node.style.setProperty('--hue', hue(name));
    return node;
  }

  function picture(kind, path) {
    var node = el('div', { class: 'mark ' + kind });
    // The paths are written below, never taken from anywhere.
    node.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
    return node;
  }
  var PICTURES = {
    check: 'M4.5 12.5l5 5L20 6.5',
    scan: 'M4 9V5h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 12h8',
    wait: 'M12 7v5l3.5 2M12 3a9 9 0 100 18 9 9 0 000-18z',
    alert: 'M12 8v5M12 16.5v.1M12 3a9 9 0 100 18 9 9 0 000-18z',
  };

  function classCard() {
    var k = state.class;
    if (!k) return null;
    var card = el('div', { class: 'klass' }, el('strong', null, k.name), k.detail ? el('span', null, k.detail) : null);
    card.style.setProperty('--hue', hue(k.name));
    return card;
  }

  function person(name, small) {
    return el('div', { class: 'me' }, avatar(name), el('span', null, el('strong', { class: 'who' }, name), small ? el('small', null, small) : null));
  }

  function message(title, text, retry, kind) {
    show(
      'centred',
      picture(kind || 'warn', PICTURES[kind === 'info' ? 'scan' : kind === 'calm' ? 'wait' : 'alert']),
      el('h1', null, title),
      el('p', { class: 'muted' }, text),
      classCard(),
      retry ? el('button', { class: 'btn primary', onclick: retry }, 'Try again') : null,
    );
  }

  var titles = {
    expired: 'Scan again',
    closed: 'Attendance has closed',
    removed: 'Speak to your teacher',
    taken: 'Already registered',
    owned: 'This phone is taken',
    offline: 'No connection',
  };

  function fail(error, retry) {
    var kind = error.reason === 'expired' ? 'info' : error.reason === 'closed' ? 'calm' : 'warn';
    var title = error.reason === 'closed' && state.sheet ? 'Collecting has stopped' : titles[error.reason];
    message(title || 'That didn’t work', error.message, error.reason === 'offline' ? retry : null, kind);
  }

  // Registering is the same for attendance and for quizzes, apart from what comes after.
  function path(action) {
    return state.sheet ? 'quiz/' + action : action;
  }

  function done() {
    var time = new Date(state.at || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    show(
      'centred done',
      picture('good', PICTURES.check),
      el('h1', null, 'You’re marked present'),
      person(state.me.name, 'Checked in at ' + time),
      classCard(),
      el('p', { class: 'muted' }, 'You can close this page.'),
    );
  }

  function ready() {
    var problem = el('p', { class: 'error', hidden: true });
    var button = el('button', { class: 'btn primary here' }, 'I’m here');
    button.addEventListener('click', function () {
      button.disabled = true;
      problem.hidden = true;
      call('present', { ticket: state.ticket }).then(
        function (data) {
          Object.assign(state, data);
          done();
        },
        function (error) {
          if (error.reason !== 'offline') return fail(error);
          button.disabled = false;
          problem.hidden = false;
          problem.textContent = error.message;
        },
      );
    });
    show('', classCard(), person(state.me.name, state.me.no), el('div', { class: 'here-ring' }, button), problem);
  }

  function register(typed) {
    var input = el('input', {
      type: 'text',
      id: 'number',
      autocomplete: 'off',
      autocapitalize: 'characters',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      maxlength: '30',
    });
    input.value = typed || '';
    var problem = el('p', { class: 'error', hidden: true });
    var button = el('button', { class: 'btn primary', type: 'submit' }, 'Find my name');
    var form = el(
      'form',
      {
        class: 'card field',
        onsubmit: function (event) {
          event.preventDefault();
          var id = input.value.trim();
          if (!id) return input.focus();
          button.disabled = true;
          problem.hidden = true;
          call(path('lookup'), { ticket: state.ticket, id: id }).then(
            function (data) {
              confirmName(id, data);
            },
            function (error) {
              if (error.reason === 'expired' || error.reason === 'closed') return fail(error);
              button.disabled = false;
              problem.hidden = false;
              problem.textContent = error.message;
            },
          );
        },
      },
      el('label', { for: 'number' }, 'Your student number or registration number'),
      input,
      button,
    );
    show(
      '',
      classCard(),
      el(
        'div',
        null,
        el('h1', null, 'Register this phone'),
        el('p', { class: 'muted' }, state.sheet ? 'You only do this once.' : 'You only do this once. Next time, you just tap “I’m here”.'),
      ),
      form,
      problem,
    );
  }

  function confirmName(id, found) {
    var yes = el('button', { class: 'btn primary' }, 'Yes, that’s me');
    var no = el('button', { class: 'btn', onclick: function () { register(id); } }, 'No, change the number');
    var problem = el('p', { class: 'error', hidden: true });
    yes.addEventListener('click', function () {
      yes.disabled = no.disabled = true;
      problem.hidden = true;
      call(path('register'), { ticket: state.ticket, id: id }).then(
        function (data) {
          Object.assign(state, data);
          if (state.sheet) sheetScreen();
          else if (state.removed) message(titles.removed, 'Your phone is registered, but your teacher removed your mark for this class.');
          else done();
        },
        function (error) {
          if (error.reason !== 'offline') return fail(error);
          yes.disabled = no.disabled = false;
          problem.hidden = false;
          problem.textContent = error.message;
        },
      );
    });
    show(
      '',
      classCard(),
      el('h1', null, 'Is this you?'),
      person(found.name, found.no),
      el('p', { class: 'muted' }, 'Saying yes ties this phone to your name. Only your teacher can undo it.'),
      yes,
      no,
      problem,
    );
  }

  // ---------- a quiz sheet ----------

  // What was scanned is kept for a while, in case the phone reloads this page
  // after the camera, when the code in the address has already changed.
  function remember() {
    try {
      var keep = {
        token: state.token,
        ticket: state.ticket,
        sheet: state.sheet,
        class: state.class,
        me: state.me,
        until: state.until,
        closes: state.closes,
        // Reloading the page must not ask for the photos again.
        received: state.received,
      };
      sessionStorage.setItem('sheet', JSON.stringify(keep));
    } catch (e) {
      /* private browsing: the student scans again */
    }
  }

  function remembered(token) {
    try {
      var kept = JSON.parse(sessionStorage.getItem('sheet'));
      return kept && kept.token === token && kept.until > Date.now() ? kept : null;
    } catch (e) {
      return null;
    }
  }

  function startSheet(token) {
    var kept = remembered(token);
    if (kept && kept.me && kept.me.listed) {
      state = kept;
      return sheetScreen();
    }
    state = { sheet: {}, token: token };
    show('', el('div', { class: 'busy', role: 'status', 'aria-label': 'Checking the code' }));
    call('quiz/scan', { token: token }).then(
      function (data) {
        state = {
          token: token,
          ticket: data.ticket,
          sheet: data.quiz,
          class: data.class,
          me: data.me,
          received: data.received,
          closes: Date.now() + data.quiz.left,
          // The ticket lasts twenty minutes.
          until: Date.now() + 19 * 60000,
        };
        if (!data.me) register('');
        else sheetScreen();
      },
      function (error) {
        fail(error, start);
      },
    );
  }

  /** Draws the photo no larger than needed, as a JPEG small enough to send. */
  function prepare(file) {
    return new Promise(function (resolve, reject) {
      var address = URL.createObjectURL(file);
      var image = new Image();
      var broken = function () {
        reject(new Error('That picture could not be opened. Take it again.'));
      };
      image.onload = function () {
        var canvases = [];
        function draw(source, width, height) {
          var canvas = document.createElement('canvas');
          canvases.push(canvas);
          canvas.width = Math.max(1, Math.round(width));
          canvas.height = Math.max(1, Math.round(height));
          canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
          return canvas;
        }
        /** Shrinking in two steps keeps thin printed lines. */
        function sized(longest) {
          var w = image.naturalWidth;
          var h = image.naturalHeight;
          var side = Math.max(w, h);
          var source = side > longest * 2 ? draw(image, (w * longest * 2) / side, (h * longest * 2) / side) : image;
          var scale = Math.min(1, longest / side);
          return draw(source, w * scale, h * scale);
        }
        try {
          var picture = sized(2000);
          var data = '';
          var qualities = [0.8, 0.65, 0.5];
          for (var i = 0; i < qualities.length; i++) {
            data = picture.toDataURL('image/jpeg', qualities[i]).split(',')[1];
            if (data.length <= 800000) break;
          }
          if (data.length > 800000) {
            picture = sized(1500);
            data = picture.toDataURL('image/jpeg', 0.55).split(',')[1];
          }
          var pixels = picture.getContext('2d').getImageData(0, 0, picture.width, picture.height).data;
          var gray = new Uint8Array(picture.width * picture.height);
          for (var p = 0; p < gray.length; p++) gray[p] = (pixels[p * 4] * 77 + pixels[p * 4 + 1] * 150 + pixels[p * 4 + 2] * 29) >> 8;
          var small = draw(picture, 240, (240 * picture.height) / picture.width);
          resolve({ data: data, preview: small.toDataURL('image/jpeg', 0.7), gray: gray, width: picture.width, height: picture.height });
        } catch (e) {
          broken();
        } finally {
          // Old phones have little room for pictures.
          canvases.forEach(function (c) {
            c.width = c.height = 0;
          });
          URL.revokeObjectURL(address);
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(address);
        broken();
      };
      image.src = address;
    });
  }

  /** Whether the answer table can be seen. True when this phone cannot tell: the teacher will see. */
  function readable(shot, questions) {
    return new Promise(function (resolve) {
      var worker;
      var finish = function (ok) {
        clearTimeout(timer);
        if (worker) worker.terminate();
        resolve(ok);
      };
      var timer = setTimeout(function () {
        finish(true);
      }, 30000);
      try {
        worker = new Worker('lib/check-worker.js');
        worker.onmessage = function (event) {
          finish(event.data.ok !== false);
        };
        worker.onerror = function () {
          finish(true);
        };
        worker.postMessage({ data: shot.gray.buffer, width: shot.width, height: shot.height, questions: questions }, [shot.gray.buffer]);
      } catch (e) {
        finish(true);
      }
    });
  }

  function take(number, file) {
    var mine = state;
    var shot = mine.shots[number - 1] || {};
    var next = { busy: true, preview: shot.preview, misses: shot.misses || 0 };
    mine.shots[number - 1] = next;
    mine.problem = '';
    sheetScreen();
    var current = function () {
      return mine === state && mine.shots[number - 1] === next;
    };
    prepare(file)
      .then(function (photo) {
        if (!current()) return;
        next.preview = photo.preview;
        sheetScreen();
        var check = number === 1 ? readable(photo, mine.sheet.questions) : Promise.resolve(true);
        return check.then(function (ok) {
          if (!current()) return;
          next.busy = false;
          next.data = photo.data;
          next.unclear = !ok;
          if (!ok) next.misses++;
          sheetScreen();
        });
      })
      .catch(function (error) {
        if (!current()) return;
        next.busy = false;
        mine.problem = error.message;
        sheetScreen();
      });
  }

  function chooser(number, label, primary) {
    var input = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'unseen' });
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) take(number, input.files[0]);
    });
    return el('label', { class: 'btn' + (primary ? ' primary' : '') }, label, input);
  }

  function pageCard(number) {
    var shot = state.shots[number - 1];
    var good = shot && shot.data && !shot.busy && !shot.unclear;
    var note = !shot
      ? number === 1
        ? 'The page with the answer table'
        : 'Not photographed yet'
      : shot.busy
        ? 'Checking the photo…'
        : good
          ? 'Ready to send'
          : shot.unclear
            ? 'The answer table can’t be seen clearly'
            : 'Not photographed yet';
    var extra = null;
    if (shot && shot.unclear && !shot.busy)
      extra = el(
        'p',
        { class: 'advice' },
        'Lay the page flat in good light. Hold the phone straight above it, with the whole page in the picture.',
      );
    // After two tries the student may send it as it is; the teacher is told.
    var anyway =
      shot && shot.unclear && !shot.busy && shot.misses >= 2
        ? el(
            'button',
            {
              class: 'btn ghost',
              type: 'button',
              onclick: function () {
                shot.unclear = false;
                sheetScreen();
              },
            },
            'Use this photo anyway',
          )
        : null;
    return el(
      'section',
      { class: 'card shot' + (good ? ' good' : shot && shot.unclear ? ' unclear' : '') },
      el(
        'div',
        { class: 'shot-head' },
        shot && shot.preview ? el('img', { src: shot.preview, alt: 'Your photo of page ' + number }) : el('span', { class: 'sheet-icon', 'aria-hidden': 'true' }, String(number)),
        el('div', null, el('strong', null, 'Page ' + number), el('small', { role: 'status' }, note)),
        shot && shot.busy ? el('span', { class: 'busy small', 'aria-hidden': 'true' }) : null,
      ),
      extra,
      shot && shot.busy ? null : chooser(number, (shot && (shot.data || shot.unclear) ? 'Retake page ' : 'Photograph page ') + number, !shot),
      anyway,
    );
  }

  function countdown() {
    var node = el('p', { class: 'countdown' });
    var mine = state;
    var tick = function () {
      var left = Math.round((mine.closes - Date.now()) / 1000);
      node.textContent =
        left > 0 ? 'Collecting closes in ' + Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2) : 'Time is up. Send your sheet now.';
      node.className = 'countdown' + (left < 30 ? ' soon' : '');
    };
    tick();
    var timer = setInterval(function () {
      if (!document.body.contains(node)) return clearInterval(timer);
      tick();
    }, 1000);
    return node;
  }

  function sheetScreen() {
    if (!state.me.listed)
      return message('You’re not on this list', 'This phone is registered to ' + state.me.name + '. That name isn’t on the list for this class. Tell your teacher.');
    if (state.received) return received();
    state.shots = state.shots || [];
    remember();
    var cards = [];
    var ready = true;
    var busy = state.sending;
    for (var n = 1; n <= state.sheet.pages; n++) {
      var shot = state.shots[n - 1];
      if (!shot || !shot.data || shot.busy || shot.unclear) ready = false;
      cards.push(pageCard(n));
    }
    var send = el(
      'button',
      { class: 'btn primary', type: 'button', disabled: !ready || !!busy, onclick: sendSheet },
      busy || 'Send my sheet',
    );
    var parts = [
      classCard(),
      el(
        'div',
        null,
        el('h1', null, state.sheet.title),
        el('p', { class: 'muted' }, 'Photograph your own sheet, ' + (state.sheet.pages === 1 ? 'the one page.' : 'every page.')),
      ),
      person(state.me.name, state.me.no),
      countdown(),
    ]
      .concat(cards)
      .concat([
        state.problem ? el('p', { class: 'error', role: 'alert' }, state.problem) : null,
        send,
        el('p', { class: 'muted fine' }, 'You can send only once, so check your photos first.'),
      ]);
    var top = window.pageYOffset;
    show.apply(null, [busy ? 'locked' : ''].concat(parts));
    window.scrollTo(0, top);
  }

  function sendSheet() {
    var mine = state;
    var pages = mine.sheet.pages;
    mine.problem = '';
    function upload(number) {
      if (number > pages) return call('quiz/send', { ticket: mine.ticket });
      var shot = mine.shots[number - 1];
      if (shot.sent) return upload(number + 1);
      mine.sending = 'Sending page ' + number + ' of ' + pages + '…';
      if (mine === state) sheetScreen();
      return call('quiz/page', { ticket: mine.ticket, page: number, data: shot.data }).then(function () {
        shot.sent = true;
        return upload(number + 1);
      });
    }
    mine.sending = 'Sending…';
    sheetScreen();
    upload(1).then(
      function () {
        if (mine !== state) return;
        mine.sending = '';
        mine.received = true;
        received();
      },
      function (error) {
        if (mine !== state) return;
        mine.sending = '';
        if (error.reason === 'received') {
          mine.received = true;
          return received();
        }
        if (error.reason === 'closed' || error.reason === 'expired') return fail(error);
        // A page that went missing is sent again with the rest.
        if (error.reason === 'pages')
          mine.shots.forEach(function (shot) {
            shot.sent = false;
          });
        mine.problem = error.message;
        sheetScreen();
      },
    );
  }

  function marksButton() {
    return el(
      'button',
      {
        class: 'btn',
        type: 'button',
        onclick: function () {
          location.hash = 'marks';
        },
      },
      'See my marks',
    );
  }

  function received() {
    remember();
    show(
      'centred done',
      picture('good', PICTURES.check),
      el('h1', null, 'Your sheet is in'),
      person(state.me.name, state.me.no),
      classCard(),
      el('p', { class: 'muted' }, 'Your marks show here once your teacher releases them.'),
      marksButton(),
    );
  }

  // ---------- released marks ----------

  function markCard(q) {
    var day = new Date(q.date + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' });
    var card = el(
      'section',
      { class: 'card result' },
      el('div', null, el('strong', null, q.title), el('small', null, q.class), el('small', null, day)),
      q.state === 'marked'
        ? el('b', { class: 'score' }, String(q.total), el('span', null, ' / ' + q.totalMax))
        : el('em', null, q.state === 'missing' ? 'No sheet received' : 'Not marked yet'),
      q.state === 'marked' && q.writtenMax
        ? el(
            'dl',
            null,
            el('div', null, el('dt', null, 'Multiple choice'), el('dd', null, q.mcq + ' / ' + q.mcqMax)),
            el('div', null, el('dt', null, 'Written'), el('dd', null, q.written + ' / ' + q.writtenMax)),
          )
        : null,
    );
    card.style.setProperty('--hue', hue(q.class));
    return card;
  }

  function showMarks() {
    var mine = state;
    show('', el('div', { class: 'busy', role: 'status', 'aria-label': 'Getting your marks' }));
    call('marks', {}).then(
      function (data) {
        if (mine !== state) return;
        show.apply(
          null,
          ['', el('div', null, el('h1', null, 'Your marks'), el('p', { class: 'muted' }, data.name))].concat(
            data.quizzes.length
              ? data.quizzes.map(markCard)
              : [el('p', { class: 'card muted' }, 'No marks have been released yet.')],
          ),
        );
      },
      function (error) {
        if (mine === state) fail(error, start);
      },
    );
  }

  function start() {
    var token = location.hash.slice(1);
    state = {};
    if (!token) return message('Scan the code in class', 'Point your phone’s camera at the QR code on the classroom screen.', null, 'info');
    if (token === 'marks') return showMarks();
    if (token.slice(0, 2) === 'Q.') return startSheet(token);
    show('', el('div', { class: 'busy', role: 'status', 'aria-label': 'Checking the code' }));
    call('scan', { token: token }).then(
      function (data) {
        state = data;
        if (!data.me) register('');
        else if (!data.me.listed)
          message('You’re not on this list', 'This phone is registered to ' + data.me.name + '. That name isn’t on the list for this class. Tell your teacher.');
        else if (data.present) done();
        else if (data.removed) message(titles.removed, 'Your teacher removed your mark for this class.');
        else ready();
      },
      function (error) {
        fail(error, start);
      },
    );
  }

  window.addEventListener('hashchange', start);
  start();
})();
