// The student's side: scan, register the phone once, tap "I'm here".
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
    message(titles[error.reason] || 'That didn’t work', error.message, error.reason === 'offline' ? retry : null, kind);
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
          call('lookup', { ticket: state.ticket, id: id }).then(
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
      el('div', null, el('h1', null, 'Register this phone'), el('p', { class: 'muted' }, 'You only do this once. Next time, you just tap “I’m here”.')),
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
      call('register', { ticket: state.ticket, id: id }).then(
        function (data) {
          Object.assign(state, data);
          if (state.removed) message(titles.removed, 'Your phone is registered, but your teacher removed your mark for this class.');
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

  function start() {
    var token = location.hash.slice(1);
    state = {};
    if (!token) return message('Scan the code in class', 'Point your phone’s camera at the QR code on the classroom screen.', null, 'info');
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
