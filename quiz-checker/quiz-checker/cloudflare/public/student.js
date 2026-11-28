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

  function classLine() {
    var k = state.class;
    return k ? el('p', { class: 'muted' }, k.detail ? k.name + ', ' + k.detail : k.name) : null;
  }

  function message(title, text, retry) {
    show(
      '',
      el('h1', null, title),
      classLine(),
      el('p', null, text),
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
    message(titles[error.reason] || 'That didn’t work', error.message, error.reason === 'offline' ? retry : null);
  }

  function done() {
    var check = el('div', { class: 'mark' });
    check.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>';
    var time = new Date(state.at || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    show(
      'done',
      check,
      el('h1', null, 'You’re marked present'),
      el('p', { class: 'who' }, state.me.name),
      classLine(),
      el('p', { class: 'muted' }, 'At ' + time + '. You can close this page.'),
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
    show('', el('h1', null, 'Hello'), el('p', { class: 'who' }, state.me.name), classLine(), button, problem);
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
        class: 'field',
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
      el('h1', null, 'Register this phone'),
      classLine(),
      el('p', null, 'You only do this once. Next time, you just tap “I’m here”.'),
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
      el('h1', null, 'Is this you?'),
      el('p', { class: 'who' }, found.name),
      el('p', { class: 'muted' }, found.no),
      el('p', null, 'Saying yes ties this phone to your name. Only your teacher can undo it.'),
      yes,
      no,
      problem,
    );
  }

  function start() {
    var token = location.hash.slice(1);
    state = {};
    if (!token) return message('Scan the code in class', 'Point your phone’s camera at the QR code on the classroom screen.');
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
