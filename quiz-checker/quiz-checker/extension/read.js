// Reads the student table on the page the teacher is looking at. Chrome copies
// this one function into the page, so it must not use anything outside itself.
// It only reads: nothing on the page is pressed, typed or changed.
//
// SAP's screen is Web Dynpro ABAP. Element ids change every session, so the
// table is found by its column headings, and the class by its labels.
export function readPage() {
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

  /** This page and the frames in it that are on screen and from the same site. */
  function documents(doc, out) {
    out.push(doc);
    all(doc, 'iframe, frame').forEach(function (frame) {
      try {
        if (shown(frame) && frame.contentDocument && frame.contentDocument.body) documents(frame.contentDocument, out);
      } catch (e) {
        // A frame from another site cannot be read from here.
      }
    });
    return out;
  }

  /** The value shown beside a label such as "Event Name". */
  function labelled(doc, name) {
    var label = all(doc, 'label').filter(function (l) {
      return text(l) === name;
    })[0];
    var target = label && label.getAttribute('for');
    var field = target && doc.getElementById(target);
    return field ? (field.value || text(field)).trim() : '';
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

  var NUMBER = /^(student|sap)\s*(no\.?|number|id)$/i;
  var NAME = /^(student\s*)?name$|^name of (the )?student$/i;
  var REGISTRATION = /^reg(istration|n)?\.?\s*(no\.?|number|id)?$/i;

  function find(heads, pattern) {
    for (var i = 0; i < heads.length; i++) if (pattern.test(heads[i])) return i;
    return -1;
  }

  /** A row as a student, or null if it is an empty row or something else. */
  function student(number, registration, name) {
    var no = text(number);
    if (!/^[A-Za-z0-9\-\/._]{3,30}$/.test(no) || (no.match(/\d/g) || []).length < 3) return null;
    var full = text(name);
    return full ? { no: no, reg: text(registration), name: full } : null;
  }

  /** SAP's tables: cells carry their column number in "cc". */
  function sapTable(table) {
    var heads = all(table, '[role="columnheader"]').map(text);
    var no = find(heads, NUMBER);
    var name = find(heads, NAME);
    if (no < 0 || name < 0) return { heads: heads };
    var reg = find(heads, REGISTRATION);
    var students = [];
    all(table, 'tr').forEach(function (tr) {
      var cells = {};
      Array.prototype.forEach.call(tr.children, function (c) {
        if (c.getAttribute('role') === 'gridcell' && c.hasAttribute('cc')) cells[c.getAttribute('cc')] = c;
      });
      var found = cells[no] && student(cells[no], cells[reg], cells[name]);
      if (found) students.push(found);
    });
    var expected = null;
    try {
      var total = JSON.parse(table.getAttribute('lsdata'))['2'];
      if (typeof total === 'number') expected = total;
    } catch (e) {
      // Without SAP's total there is nothing to compare with.
    }
    return { heads: heads, students: students, expected: expected };
  }

  /** Any other table with the same headings in one of its first rows. */
  function plainTable(table) {
    var rows = Array.prototype.slice.call(table.rows);
    for (var i = 0; i < Math.min(rows.length, 4); i++) {
      var heads = Array.prototype.map.call(rows[i].cells, text);
      var no = find(heads, NUMBER);
      var name = find(heads, NAME);
      if (no < 0 || name < 0) continue;
      var reg = find(heads, REGISTRATION);
      var students = [];
      rows.slice(i + 1).forEach(function (tr) {
        var found = student(tr.cells[no], tr.cells[reg], tr.cells[name]);
        if (found) students.push(found);
      });
      return { heads: heads, students: students, expected: null };
    }
    return null;
  }

  /** Whether this frame is one the teacher can see. SAP keeps closed screens in hidden ones. */
  function onScreen(win) {
    try {
      while (win.frameElement) {
        if (!shown(win.frameElement)) return false;
        win = win.parent;
      }
    } catch (e) {
      // The page around it is from another site, so there is no telling.
    }
    return true;
  }

  var best = null;
  /** Column headings of the tables seen, to report a screen that was not understood. */
  var seen = [];
  var docs = onScreen(window) ? documents(document, []) : [];
  docs.forEach(function (doc) {
    all(doc, 'table').forEach(function (table) {
      if (!shown(table)) return;
      var sap = table.getAttribute('ct') === 'ST';
      // Tables inside SAP's own table are pieces of it.
      if (!sap && table.closest('table[ct="ST"]')) return;
      var read = sap ? sapTable(table) : plainTable(table);
      if (!read) return;
      if (sap) seen.push(read.heads.join(' / '));
      if (!read.students || !read.students.length) return;
      if (best && best.students.length >= read.students.length) return;
      var once = {};
      best = {
        event: labelled(doc, 'Event Name'),
        code: titled(doc, 'Module Abbr.'),
        expected: read.expected,
        students: read.students.filter(function (s) {
          if (once[s.no]) return false;
          return (once[s.no] = true);
        }),
      };
    });
  });
  return { found: best, documents: docs.length, tables: seen };
}
