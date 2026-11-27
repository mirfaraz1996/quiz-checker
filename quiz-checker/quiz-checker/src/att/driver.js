// Runs inside the university's SAP page (not inside the app). It reads the home
// page, the class list and the attendance screen, and presses one control at a
// time when the app asks.
//
// The screen is SAP Web Dynpro ABAP. Element ids change every session, so
// everything is found by role, control type, label or column heading.
//
// Sent to the page as text, so it must stay one self-contained function that
// returns a JSON string, with nothing newer than iOS 15 understands.
function qcDriver(command) {
  var MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  function all(root, selector) {
    return Array.prototype.slice.call(root.querySelectorAll(selector));
  }
  function text(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }
  function shown(el) {
    if (!el || !el.getClientRects().length) return false;
    var style = el.ownerDocument.defaultView.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }
  function data(el) {
    try {
      return JSON.parse(el.getAttribute('lsdata')) || {};
    } catch (e) {
      return {};
    }
  }

  /** This page and the frames in it that are on screen and from the same site. */
  function documents(doc, out) {
    out.push(doc);
    all(doc, 'iframe, frame').forEach(function (frame) {
      try {
        if (shown(frame) && frame.contentDocument && frame.contentDocument.body) documents(frame.contentDocument, out);
      } catch (e) {
        // A frame from another site cannot be read.
      }
    });
    return out;
  }

  /** Counts the page's own requests to the server, to know when it has finished. */
  function network(win) {
    if (win.__qcNet) return win.__qcNet;
    var net = (win.__qcNet = { open: 0, at: Date.now() });
    var begin = function () {
      net.open++;
      net.at = Date.now();
    };
    var end = function () {
      net.open = Math.max(0, net.open - 1);
      net.at = Date.now();
    };
    var proto = win.XMLHttpRequest && win.XMLHttpRequest.prototype;
    if (proto) {
      var send = proto.send;
      proto.send = function () {
        begin();
        this.addEventListener('loadend', end, { once: true });
        try {
          return send.apply(this, arguments);
        } catch (e) {
          end();
          throw e;
        }
      };
    }
    if (win.fetch) {
      var fetch = win.fetch;
      win.fetch = function () {
        begin();
        var wait = fetch.apply(this, arguments);
        wait.then(end, end);
        return wait;
      };
    }
    return net;
  }

  /** The value shown beside a label such as "Class Date". */
  function labelled(doc, name) {
    var label = all(doc, 'label[ct="L"]').filter(function (l) {
      return text(l) === name;
    })[0];
    if (!label) return { label: null, value: '' };
    var target = label.getAttribute('for');
    return { label: label, value: text(target && doc.getElementById(target)) };
  }

  function titled(doc, start) {
    var found = all(doc, '[title]').filter(function (e) {
      return e.getAttribute('title').indexOf(start + ' ') === 0;
    })[0];
    return found
      ? found
          .getAttribute('title')
          .slice(start.length + 1)
          .trim()
      : '';
  }

  function isoDate(day, month, year) {
    return year + '-' + (month < 10 ? '0' : '') + month + '-' + (day < 10 ? '0' : '') + day;
  }

  function calendarCells(doc) {
    return all(doc, '[ct="DN"] td[dayid][role="gridcell"]')
      .map(function (td) {
        var m = /^(\d{1,2}) ([A-Za-z]+) (\d{4})/.exec(td.getAttribute('aria-label') || '');
        if (!m || MONTHS.indexOf(m[2]) < 0) return null;
        var title = td.getAttribute('title') || '';
        var status = /Incomplete/i.test(title)
          ? 'incomplete'
          : /Attendance Complete/i.test(title)
            ? 'done'
            : /Future Class/i.test(title)
              ? 'upcoming'
              : 'none';
        return { el: td, date: isoDate(Number(m[1]), MONTHS.indexOf(m[2]) + 1, m[3]), status: status };
      })
      .filter(Boolean);
  }

  /** The first table that has all of these column headings. */
  function tableWith(doc, wanted) {
    var tables = all(doc, 'table[ct="ST"]');
    for (var i = 0; i < tables.length; i++) {
      var heads = all(tables[i], '[role="columnheader"]').map(text);
      var has = wanted.every(function (name) {
        return heads.indexOf(name) >= 0;
      });
      if (has) return { el: tables[i], heads: heads };
    }
    return null;
  }

  /** The student table, with each wanted column found by its heading. */
  function studentTable(doc) {
    return tableWith(doc, ['CM: Absence Reason']);
  }

  /** The table on the screen where the class is chosen. */
  function eventTable(doc) {
    return tableWith(doc, ['Event Description', 'Module (Abbrev.)']);
  }

  /** A table row's cells, by column number. */
  function cellsOf(tr) {
    var cells = {};
    Array.prototype.forEach.call(tr.children, function (c) {
      if (c.getAttribute('role') === 'gridcell' && c.hasAttribute('cc')) cells[c.getAttribute('cc')] = c;
    });
    return cells;
  }

  function readEvents(table) {
    var column = function (name) {
      return String(table.heads.indexOf(name));
    };
    var events = [];
    all(table.el, 'tr').forEach(function (tr) {
      var cells = cellsOf(tr);
      var title = text(cells[column('Event Description')]);
      if (!title) return;
      var code = text(cells[column('Module (Abbrev.)')]);
      events.push({
        row: tr,
        cells: cells,
        key: code + '|' + title,
        title: title,
        code: code,
        module: text(cells[column('Module (Desc.)')]),
        selected: tr.getAttribute('aria-selected') === 'true',
      });
    });
    return events;
  }

  /** What a labelled drop-down shows, such as the academic year. */
  function chosen(doc, name) {
    var label = labelled(doc, name).label;
    var input = label && doc.getElementById(label.getAttribute('for'));
    return input && input.value ? input.value.trim() : '';
  }

  /** The messages SAP is listing at the foot of the screen. */
  function messages(doc) {
    var out = [];
    all(doc, '[ierrormsgcount]').forEach(function (area) {
      all(area, '[role="listitem"]').forEach(function (item) {
        var body = item.querySelector('.lsMSGText');
        if (!text(body)) return;
        var icon = item.querySelector('[role="img"][title]');
        out.push({
          id: item.id || area.id,
          type: icon ? icon.getAttribute('title').toLowerCase() : '',
          text: text(body),
          area: area,
        });
      });
    });
    return out;
  }

  /** The buttons on screen that can be pressed and carry this label. */
  function buttons(doc, label) {
    return all(doc, '[ct="B"]').filter(function (b) {
      return data(b)['0'] === label && b.getAttribute('aria-disabled') !== 'true' && shown(b);
    });
  }

  function readRows(table) {
    var column = function (name) {
      return String(table.heads.indexOf(name));
    };
    var wanted = {
      no: column('Student No'),
      reg: column('Registration Number'),
      name: column('Student Name'),
      reason: column('CM: Absence Reason'),
      total: column('Total Exc.'),
      time: column('Class Duration'),
    };
    var rows = [];
    var problem = '';
    all(table.el, 'tr').forEach(function (tr) {
      var cells = cellsOf(tr);
      if (Object.keys(cells).length < 4 || !cells[wanted.no]) return;
      var no = text(cells[wanted.no]);
      if (!no) return;
      var input = cells[wanted.reason] && cells[wanted.reason].querySelector('input[ct="CB"]');
      if (!/^\d{5,}$/.test(no) || !input) {
        problem = 'The student table is laid out differently than expected.';
        return;
      }
      rows.push({
        input: input,
        no: no,
        reg: text(cells[wanted.reg]),
        name: text(cells[wanted.name]),
        value: input.value.trim(),
        locked: input.getAttribute('aria-disabled') === 'true',
        total: text(cells[wanted.total]),
        time: text(cells[wanted.time]),
      });
    });
    var seen = {};
    rows.forEach(function (r) {
      if (seen[r.no]) problem = 'A student is listed twice.';
      seen[r.no] = true;
    });
    var expected = data(table.el)['2'];
    return { rows: rows, expected: typeof expected === 'number' ? expected : null, problem: problem };
  }

  function completedBox(doc) {
    return all(doc, '[role="checkbox"]').filter(function (c) {
      return /Attendance Completed/i.test(text(c));
    })[0];
  }

  function press(el) {
    var win = el.ownerDocument.defaultView;
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'center' });
    var box = el.getBoundingClientRect();
    var at = {
      bubbles: true,
      cancelable: true,
      view: win,
      button: 0,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (type) {
      var pointer = type.indexOf('pointer') === 0;
      if (pointer && !win.PointerEvent) return;
      var extra = pointer ? { pointerType: 'mouse', isPrimary: true } : {};
      var Kind = pointer ? win.PointerEvent : win.MouseEvent;
      el.dispatchEvent(new Kind(type, Object.assign({}, at, extra)));
    });
  }

  /** The space bar on a control, which also selects a table row. */
  function space(el) {
    var win = el.ownerDocument.defaultView;
    if (el.focus) el.focus();
    ['keydown', 'keyup'].forEach(function (type) {
      var event = new win.KeyboardEvent(type, { bubbles: true, cancelable: true, key: ' ', code: 'Space' });
      // Older key handlers read the numbers.
      ['keyCode', 'which'].forEach(function (name) {
        Object.defineProperty(event, name, {
          get: function () {
            return 32;
          },
        });
      });
      el.dispatchEvent(event);
    });
  }

  /** The home page's tile that opens attendance. */
  function homeTile() {
    return all(document, '.sapMGT').filter(function (tile) {
      return /^\s*Mark Attendance\b/i.test(tile.getAttribute('aria-label') || text(tile)) && shown(tile);
    })[0];
  }

  var docs = documents(document, []);
  var page = docs.filter(function (d) {
    return d.querySelector('[ct="DN"] td[dayid]');
  })[0];
  var chooser = page
    ? undefined
    : docs.filter(function (d) {
        return eventTable(d);
      })[0];
  /** The document the attendance application is drawn in. */
  var app = page || chooser;

  function read() {
    var out = {
      page: page ? 'attendance' : chooser ? 'select' : 'other',
      pending: 0,
      quiet: 1e9,
      loading: false,
      event: '',
      module: '',
      code: '',
      days: [],
      klass: null,
      saved: [],
      errors: [],
      messages: [],
      events: [],
      term: '',
      more: false,
      dialog: false,
      list: false,
      problem: '',
    };
    var password = false;
    docs.forEach(function (d) {
      if (all(d, 'input[type="password"]').some(shown)) password = true;
      if (shown(d.getElementById('ur-loading'))) out.loading = true;
      if (all(d, '[ct="PW"]').some(shown)) out.dialog = true;
    });
    if (!page && password) out.page = 'login';
    // The home page: its attendance tile is showing and no application is open over it.
    else if (!app && !all(document, 'iframe[id^="application-"]').some(shown) && homeTile()) out.page = 'home';
    if (!app) return out;

    var net = network(app.defaultView);
    out.pending = net.open;
    out.quiet = Date.now() - net.at;
    out.messages = messages(app).map(function (m) {
      return { id: m.id, type: m.type, text: m.text };
    });

    if (chooser) {
      var list = eventTable(chooser);
      out.events = readEvents(list).map(function (e) {
        return { key: e.key, title: e.title, code: e.code, module: e.module, selected: e.selected };
      });
      var total = data(list.el)['2'];
      out.more = typeof total === 'number' && total > out.events.length;
      out.term = [chosen(chooser, 'Academic Session'), chosen(chooser, 'Academic Year')].filter(Boolean).join(' ');
      return out;
    }

    out.event = labelled(page, 'Event Name').value;
    out.module = titled(page, 'Module Desc.');
    out.code = titled(page, 'Module Abbr.');

    var days = {};
    calendarCells(page).forEach(function (c) {
      if (!days[c.date] || days[c.date] === 'none') days[c.date] = c.status;
    });
    out.days = Object.keys(days)
      .sort()
      .map(function (date) {
        return { date: date, status: days[date] };
      });

    all(page, '[isuccessmsgcount]').forEach(function (area) {
      if (Number(area.getAttribute('isuccessmsgcount')) > 0 && /saved successfully/i.test(text(area))) out.saved.push(area.id);
    });
    var listed = messages(page);
    all(page, '[ierrormsgcount]').forEach(function (area) {
      if (!(Number(area.getAttribute('ierrormsgcount')) > 0)) return;
      var wrong = listed.filter(function (m) {
        return m.area === area && m.type === 'error';
      });
      if (!wrong.length) out.errors.push(text(area).slice(0, 300));
      wrong.forEach(function (m) {
        out.errors.push(m.text);
      });
    });

    var table = studentTable(page);
    var when = labelled(page, 'Class Date');
    var date = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(when.value);
    if (table && date) {
      var read_ = readRows(table);
      var box = completedBox(page);
      var timeRow = labelled(page, 'Class Time').label;
      var times = timeRow ? text(timeRow.closest('tr')).match(/\d\d:\d\d(?=:\d\d)/g) || [] : [];
      out.problem = read_.problem;
      out.klass = {
        date: date[3] + '-' + date[2] + '-' + date[1],
        start: times[0] || '',
        end: times[1] || '',
        completed: box ? box.getAttribute('aria-checked') === 'true' : null,
        expected: read_.expected,
        rows: read_.rows.map(function (r) {
          return { no: r.no, reg: r.reg, name: r.name, value: r.value, locked: r.locked, total: r.total };
        }),
      };
    }
    out.list = all(page, '[ct="LIB_P"]').some(function (l) {
      return l.style.visibility === 'visible' && l.style.display !== 'none';
    });
    return out;
  }

  /** What kind of controls are on screen, for a report. No names or numbers. */
  function outline() {
    return docs.map(function (d, i) {
      var kinds = {};
      all(d, '[ct]').forEach(function (e) {
        var kind = e.getAttribute('ct');
        kinds[kind] = (kinds[kind] || 0) + 1;
      });
      var labels = all(d, '[ct="B"]')
        .filter(shown)
        .map(function (b) {
          return data(b)['0'];
        })
        .filter(Boolean);
      var heads = all(d, 'table[ct="ST"]').map(function (t) {
        return all(t, '[role="columnheader"]').map(text).join('/');
      });
      return (
        'frame ' +
        i +
        ': ' +
        (Object.keys(kinds)
          .sort()
          .map(function (k) {
            return k + ' ' + kinds[k];
          })
          .join(', ') || 'no SAP controls') +
        (labels.length ? '; buttons ' + labels.join(', ') : '') +
        (heads.length ? '; tables ' + heads.join(' and ') : '')
      );
    });
  }

  /** A button by its label, when there is exactly one. */
  function button(doc, label) {
    var found = buttons(doc, label);
    return found.length === 1 ? { el: found[0] } : { why: 'SAP’s ' + label + ' button was not found.' };
  }

  /** The one control a command is about, or why there is none. */
  function target() {
    if (command.cmd === 'launch') {
      var tile = !app && homeTile();
      return tile ? { el: tile } : { why: 'The home page is not open.' };
    }
    if (command.cmd === 'pick' || command.cmd === 'continue') {
      if (!chooser) return { why: 'The class list is not open.' };
      var events = readEvents(eventTable(chooser));
      var matching = events.filter(function (e) {
        return e.key === command.key;
      });
      if (matching.length !== 1) return { why: 'That class is not in SAP’s list.' };
      if (command.cmd === 'pick') {
        var cells = matching[0].cells;
        // The box at the start of the row, or failing that the name in it.
        var cell = command.way === 1 ? cells['1'] : cells['0'];
        var inner = cell && (command.way === 1 ? cell.querySelector('[ct]') : cell.querySelector('[tabindex]'));
        return cell
          ? { el: inner || cell, done: matching[0].selected, key: command.way === 2 }
          : { why: 'That row cannot be selected.' };
      }
      var picked = events.filter(function (e) {
        return e.selected;
      });
      if (picked.length !== 1 || picked[0].key !== command.key) return { why: 'That class is not selected on SAP.' };
      return button(chooser, 'Continue');
    }
    if (!page) return { why: 'The attendance screen is not open.' };
    if (command.cmd === 'restart') return button(page, 'Start Over');
    if (command.cmd === 'day') {
      var same = calendarCells(page).filter(function (c) {
        return c.date === command.date;
      });
      var day =
        same.filter(function (c) {
          return c.status !== 'none';
        })[0] || same[0];
      return day ? { el: day.el.querySelector('.lsCalItemText') || day.el } : { why: 'That date is not in the calendar.' };
    }
    if (command.cmd === 'month') {
      var arrow = page.querySelector('[ct="DN"] [title="' + (command.dir < 0 ? 'Previous Month' : 'Next Month') + '"]');
      return arrow ? { el: arrow } : { why: 'The calendar arrows were not found.' };
    }
    if (command.cmd === 'complete') {
      var box = completedBox(page);
      return box && box.getAttribute('aria-disabled') !== 'true' ? { el: box } : { why: 'The completed box cannot be changed.' };
    }
    if (command.cmd === 'save') return button(page, 'Save');
    var table = studentTable(page);
    var row =
      table &&
      readRows(table).rows.filter(function (r) {
        return r.no === command.no;
      })[0];
    if (!row) return { why: 'The student is no longer in the table.' };
    if (row.locked) return { why: 'SAP has locked the marks for this class.' };
    if (command.cmd === 'open') return { el: page.getElementById(row.input.id + '-btn') || row.input };
    if (command.cmd === 'choose') {
      var list = page.getElementById(data(row.input)['3']);
      if (!list || list.style.visibility !== 'visible' || list.style.display === 'none') return { why: 'closed' };
      var item = list.querySelector('[ct="LIB_I"][data-itemkey="' + (command.absent ? '001' : '') + '"]');
      if (!item || (command.absent && item.getAttribute('data-itemvalue1') !== 'Absent'))
        return { why: 'SAP’s list of choices has changed.' };
      return { el: item };
    }
    return { why: 'Unknown request.' };
  }

  if (command.cmd === 'state') return JSON.stringify(read());
  if (command.cmd === 'outline') return JSON.stringify(outline());
  var found = target();
  if (!found.el) return JSON.stringify({ ok: false, why: found.why });
  if (!command.dry && !found.done) {
    if (app) network(app.defaultView).at = Date.now();
    // Changing the address is the surest way from the home page to the application.
    if (command.cmd === 'launch' && !command.tile && /^#\w/.test(command.hash) && window.location.hash !== command.hash)
      window.location.hash = command.hash;
    else if (found.key) space(found.el);
    else press(found.el);
  }
  return JSON.stringify({ ok: true, target: found.el.id || (found.el.closest('[id]') || {}).id });
}
