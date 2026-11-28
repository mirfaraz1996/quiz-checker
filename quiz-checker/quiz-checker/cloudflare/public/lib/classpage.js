import { i as e } from "./rolldown-runtime.js";
// src/core/timetable.ts
var t = [
	[
		540,
		595,
		"Lecture 1"
	],
	[
		595,
		650,
		"Lecture 2"
	],
	[
		650,
		670,
		"Break"
	],
	[
		670,
		725,
		"Lecture 3"
	],
	[
		725,
		780,
		"Lecture 4"
	],
	[
		780,
		840,
		"Break"
	],
	[
		840,
		895,
		"Lecture 5"
	],
	[
		895,
		950,
		"Lecture 6"
	],
	[
		950,
		1005,
		"Lecture 7"
	]
].map(([e, t, n]) => ({
	start: e,
	end: t,
	label: n,
	...n === "Break" ? { break: !0 } : {}
})), n = () => ({
	title: "",
	sources: [],
	periods: [],
	teachers: [],
	lessons: [],
	remind: {
		on: !1,
		lead: 10
	}
}), r = (e, t) => e.localeCompare(t, void 0, {
	numeric: !0,
	sensitivity: "base"
}), i = (e) => e.replace(/^(?:(?:dr|mr|mrs|ms|miss|prof|engr|sir|madam)\b\.?\s*)+/i, ""), a = (e) => e.slice().sort((e, t) => r(i(e), i(t)));
function o(e) {
	let t = e.replace(/\s+/g, " ").trim(), n = null, r = "", i = "", a = t.match(/\(\s*(\d+)\s*(?:st|nd|rd|th)?\s*sem(?:ester)?\.?\s*\)\s*$/i);
	a && (n = Number(a[1]), t = t.slice(0, t.length - a[0].length).trim());
	let o = t.match(/\s*[-–]?\s*\bsec(?:tion|\.)?\s+([A-Za-z0-9]{1,3})\s*$/i);
	o && (i = o[1].toUpperCase(), t = t.slice(0, t.length - o[0].length).trim());
	let s = t.match(/^([A-Z]{1,2}-\d{2})\s+/);
	return s && (r = s[1], t = t.slice(s[0].length)), {
		full: e,
		batch: r,
		program: t,
		section: i,
		semester: n
	};
}
function s(e) {
	let t = o(e), n = t.program.split(" "), r = t.program;
	if (r.length > 16) {
		let e = /^(BS|MS|B\.?|M\.?|BE|BBA|MBA|PhD)$/i.test(n[0]) ? n.shift() : "", t = n.filter((e) => /^[A-Za-z]/.test(e) && !/^(and|of|the)$/i.test(e));
		r = [e, t.length > 1 ? t.map((e) => e[0].toUpperCase()).join("") : n.join(" ")].filter(Boolean).join(" ");
	}
	return [r, `${t.semester ?? ""}${t.section}`].filter(Boolean).join(" ");
}
function c(e) {
	let t = e.trim(), n = "", r = "", i = t.match(/^([A-Z]{2,5}[- ]?\d{3}[A-Z]?)\s+/);
	i && (n = i[1], t = t.slice(i[0].length));
	let a = t.match(/\s*\(([^()]*)\)\s*$/);
	return a && /^(\d\s*\+\s*\d|lab|theory|th|pr|practical)$/i.test(a[1].trim()) && (r = a[1].trim(), t = t.slice(0, t.length - a[0].length)), {
		code: n,
		title: t || e,
		note: r,
		lab: /\blab\b|practical/i.test(e)
	};
}
function l(e) {
	let t = {};
	return e.filter((e) => e && !t[e] && (t[e] = !0));
}
var u = (e) => l(e.lessons.flatMap((e) => e.groups)).sort(p), d = (e) => l(e.lessons.map((e) => e.room)).sort(r), f = (e) => l(e.lessons.map((e) => e.subject)).sort((e, t) => r(c(e).title, c(t).title));
function p(e, t) {
	let n = o(e), i = o(t);
	return r(n.program, i.program) || (n.semester ?? 99) - (i.semester ?? 99) || r(n.section, i.section) || r(e, t);
}
function m(e, t) {
	return t === "teacher" ? a(e.teachers) : t === "class" ? u(e) : t === "room" ? d(e) : f(e);
}
var h = (e, t) => t.kind === "teacher" ? e.teachers.includes(t.name) : m(e, t.kind).includes(t.name);
function g(e, t) {
	return t.kind === "teacher" ? e.teacher === t.name : t.kind === "class" ? e.groups.includes(t.name) : t.kind === "room" ? e.room === t.name : e.subject === t.name;
}
var _ = (e, t) => e.day - t.day || e.start - t.start || e.end - t.end || r(e.teacher, t.teacher), v = (e, t) => e.lessons.filter((e) => g(e, t)).sort(_), y = (e) => e.periods.length ? e.periods : t, b = (e) => y(e).filter((e) => !e.break);
function x(e, t) {
	let n = b(e).filter((e) => Math.min(e.end, t.end) - Math.max(e.start, t.start) > (e.end - e.start) / 2).length;
	return Math.max(1, n);
}
var S = (e, t) => e.groups.slice().sort().join("/") === t.groups.slice().sort().join("/"), C = (e, t) => e.subject === t.subject && e.room === t.room && S(e, t);
function w(e, t) {
	let n = [];
	for (let r of t.slice().sort(_)) {
		let t = n.find((e) => e.teacher === r.teacher && e.day === r.day && C(e, r) && r.start >= e.start && r.start <= e.end);
		t ? (t.end = Math.max(t.end, r.end), t.ids.push(r.id), t.lectures = x(e, t)) : n.push({
			...r,
			ids: [r.id],
			teachers: [r.teacher],
			lectures: x(e, r)
		});
	}
	let r = [];
	for (let e of n) {
		let t = r.find((t) => t.day === e.day && t.start === e.start && t.end === e.end && C(t, e));
		t ? (t.ids.push(...e.ids), t.teachers.push(...e.teachers)) : r.push(e);
	}
	return r;
}
var T = (e, t) => w(e, v(e, t)), E = (e, t, n) => e.start < n && t < e.end;
function D(e, t) {
	let n = t.reduce((e, t) => t.periods.length > e.length ? t.periods : e, []);
	return {
		name: e,
		institution: t.find((e) => e.institution)?.institution ?? "",
		periods: n,
		teachers: l(t.map((e) => e.teacher)),
		lessons: t.flatMap((e) => e.lessons.map((t) => ({
			teacher: e.teacher,
			day: t.day,
			start: t.start,
			end: t.end,
			subject: t.subject,
			room: t.room,
			groups: t.groups
		})))
	};
}
function O(e, t, r, i, o) {
	let s = e && r === "add" ? e : {
		...n(),
		remind: e?.remind ?? n().remind
	}, c = s.lessons.filter((e) => e.manual || !t.teachers.includes(e.teacher)), u = s.periods.slice();
	for (let e of t.periods) u.some((t) => E(t, e.start, e.end)) || u.push(e);
	let d = {
		title: t.institution || s.title,
		sources: [...s.sources.filter((e) => e.name !== t.name), {
			name: t.name,
			added: o,
			teachers: t.teachers.length,
			lessons: t.lessons.length
		}],
		periods: u.sort((e, t) => e.start - t.start),
		teachers: a(l([...s.teachers, ...t.teachers])),
		lessons: [...c, ...t.lessons.map((e) => ({
			...e,
			id: i()
		}))],
		remind: s.remind
	}, f = e?.me;
	return f && h(d, f) && (d.me = f), d;
}
// src/core/timetableParse.ts
var k = /^(\d{1,2})[:.](\d{2})\s*([ap])?\.?(?:m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})[:.](\d{2})\s*([ap])?\.?(?:m\.?)?$/i, A = /^(mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|rs|rsday|r|urday)?\.?$/i, j = [
	"mon",
	"tue",
	"wed",
	"thu",
	"fri",
	"sat",
	"sun"
], M = /break|lunch|recess|prayer/i, N = (e) => (e.x0 + e.x1) / 2, P = (e) => (e.y0 + e.y1) / 2, F = (e) => e.replace(/\s+/g, " ").trim();
function I(e) {
	let t = F(e).match(k);
	if (!t) return null;
	let [, n, r, i, a, o, s] = t, c = (e, t, n) => {
		let r = Number(e);
		return n ? r = r % 12 + (n.toLowerCase() === "p" ? 12 : 0) : r < 7 && (r += 12), r * 60 + Number(t);
	}, l = c(a, o, s), u = c(n, r, i ?? s);
	return u >= l && !i && (u -= 720), u >= 0 && u < l ? {
		start: u,
		end: l
	} : null;
}
function L(e) {
	let t = e.slice().sort((e, t) => t.y0 - e.y0 || e.x0 - t.x0), n = [];
	for (let e of t) {
		let t = n.find((t) => Math.abs(t[0].y0 - e.y0) < e.size * .4 && Math.abs(t[0].size - e.size) < .3);
		t ? t.push(e) : n.push([e]);
	}
	return n.flatMap((e) => {
		e.sort((e, t) => e.x0 - t.x0);
		let t = [];
		for (let n of e) {
			let e = t[t.length - 1];
			e && n.x0 - e[e.length - 1].x1 < n.size * .7 ? e.push(n) : t.push([n]);
		}
		return t;
	}).map((e) => {
		let t = "";
		return e.forEach((n, r) => {
			r && n.x0 - e[r - 1].x1 > n.size * .15 && (t += " "), t += n.str;
		}), {
			str: F(t),
			x0: e[0].x0,
			x1: Math.max(...e.map((e) => e.x1)),
			y0: Math.min(...e.map((e) => e.y0)),
			y1: Math.max(...e.map((e) => e.y1)),
			size: e[0].size
		};
	});
}
function R(e) {
	let t = [];
	for (let n of e.slice().sort((e, t) => t.y0 - e.y0)) {
		let e = t.find((e) => Math.abs(e.size - n.size) < .3 && e.y0 - n.y1 < n.size * .9 && e.y0 > n.y0 && n.x0 < e.x1 + 1 && e.x0 < n.x1 + 1 && (Math.abs(e.x0 - n.x0) < 2.5 || Math.abs(e.x1 - n.x1) < 2.5 || Math.abs(N(e) - N(n)) < 2.5));
		e ? (e.str = F(`${e.str} ${n.str}`), e.x0 = Math.min(e.x0, n.x0), e.x1 = Math.max(e.x1, n.x1), e.y0 = n.y0) : t.push({ ...n });
	}
	return t;
}
function z(e) {
	return F(e).replace(/\)\s*[/,]/g, ")\n").replace(/(?:\/|\))\s*(?=[A-Z]{1,2}-\d{2}\b)/g, (e) => e.startsWith(")") ? ")\n" : "\n").split("\n").map((e) => F(e.replace(/\/+\s*$/, ""))).filter(Boolean);
}
function B(e) {
	return F(e.replace(/\b(Dr|Mr|Mrs|Ms|Prof|Engr)\.(?=\S)/gi, "$1. "));
}
function V(e) {
	let t = [];
	for (let n of e.slice().sort((e, t) => e - t)) (!t.length || n - t[t.length - 1] > 1.5) && t.push(n);
	return t;
}
var H = (e) => e.toLowerCase().replace(/[^a-z0-9]/g, "");
function U(e, t) {
	let n = e.filter((e) => e.str.trim());
	if (!n.length) return { error: "There is no text on this page. A scanned or photographed timetable cannot be read." };
	let r = t.filter((e) => Math.abs(e.x1 - e.x2) < .6), i = t.filter((e) => Math.abs(e.y1 - e.y2) < .6), a = (e) => V(r.filter((t) => Math.min(t.y1, t.y2) - .5 <= e && Math.max(t.y1, t.y2) + .5 >= e).map((e) => e.x1)), o = (e) => V(i.filter((t) => Math.min(t.x1, t.x2) - .5 <= e && Math.max(t.x1, t.x2) + .5 >= e).map((e) => e.y1)), s = (e, t) => {
		let n = e.findIndex((e) => e > t);
		return n > 0 ? [e[n - 1], e[n]] : null;
	}, c = (e) => e.map((e) => ({
		bit: e,
		time: I(e.str)
	})).filter((e) => e.time), l = c(n);
	l.length < 2 && (l = c(L(n)));
	let u = l.flatMap(({ bit: e, time: t }) => {
		let n = s(a(P(e)), N(e));
		return n ? [{
			x0: n[0],
			x1: n[1],
			bit: e,
			...t
		}] : [];
	}).sort((e, t) => e.x0 - t.x0);
	if (u.length < 2) return { error: "No lecture times were found on this page." };
	let d = u[0].x0, f = u[u.length - 1].x1, p = Math.max(...u.map((e) => e.bit.y1)), m = u.map((e) => {
		let t = n.filter((t) => t.y0 >= e.bit.y1 - 1 && t.y0 < e.bit.y1 + 40 && N(t) > e.x0 && N(t) < e.x1).sort((e, t) => e.y0 - t.y0)[0], r = t ? F(t.str) : "";
		return {
			start: e.start,
			end: e.end,
			label: r,
			...M.test(r) ? { break: !0 } : {}
		};
	}), h = 0;
	for (let e of m) e.break || (e.label = e.label || `Lecture ${++h}`);
	let g = n.filter((e) => A.test(e.str.trim()) && N(e) < d).flatMap((e) => {
		let t = s(o(N(e)), P(e)), n = j.indexOf(e.str.trim().slice(0, 3).toLowerCase());
		return t ? [{
			day: n,
			y0: t[0],
			y1: t[1]
		}] : [];
	});
	if (!g.length) return { error: "No day names were found beside the grid." };
	let _ = [], v = [];
	for (let e of g) {
		let t = a((e.y0 + e.y1) / 2).filter((e) => e >= d - 1 && e <= f + 1);
		for (let r = 0; r + 1 < t.length; r++) {
			let i = t[r], a = t[r + 1], o = u.filter((e, t) => {
				let n = (e.x0 + e.x1) / 2;
				return n > i && n < a && !m[t].break;
			});
			if (!o.length) continue;
			let s = n.filter((t) => N(t) > i && N(t) < a && P(t) > e.y0 && P(t) < e.y1);
			if (!s.length) continue;
			let c = e.y1 - e.y0, l = "", d = "", f = [];
			for (let t of R(L(s))) {
				if (M.test(t.str) && t.str.length < 8) continue;
				let n = Math.max(6, (a - i) * .07, t.size * 1.8);
				t.x0 - i < n && t.y0 - e.y0 < c * .22 ? d = F(`${d} ${t.str}`) : a - t.x1 < n && e.y1 - t.y1 < c * .2 ? l = F(`${l} ${t.str}`) : f.push(t.str);
			}
			f.length ? _.push({
				day: e.day,
				start: o[0].start,
				end: o[o.length - 1].end,
				lectures: o.length,
				subject: F(f.join(" ")),
				room: l,
				groups: z(d)
			}) : (d || l) && v.push("A box has a room or class but no subject.");
		}
	}
	let y = L(n.filter((e) => e.y0 > p + 12 && N(e) < f)).sort((e, t) => t.size - e.size || t.y0 - e.y0), b = y.length ? B(y[0].str.replace(/^\s*(?:time\s*table|teacher)(?:\s+for)?\s*[:\-–]?\s*/i, "")) : "";
	if (!b) return { error: "No teacher name was found at the top of this page." };
	let x = y.length > 1 ? y[1].str : "", S = null, C = n.filter((e) => e.x0 > f + 1 && e.y0 < p + 60 && /^\d{1,3}$/.test(e.str.trim()));
	if (C.length) {
		let e = {};
		for (let t of _) e[H(t.subject)] = (e[H(t.subject)] ?? 0) + t.lectures;
		for (let t of C) {
			let r = n.filter((e) => e !== t && e.x0 > f + 1 && e.x1 <= t.x0 + 1 && Math.abs(e.y0 - t.y0) < t.size * .6).sort((e, t) => e.x0 - t.x0).map((e) => e.str).join(" "), i = Number(t.str);
			if (/lessons|lectures|total|periods/i.test(r)) S = i;
			else if (r) {
				let t = e[H(r)];
				t !== void 0 && t !== i && v.push(`${F(r)}: the page says ${i}, ${t} read.`);
			}
		}
	}
	let w = _.reduce((e, t) => e + t.lectures, 0);
	return S !== null && S !== w && v.push(`The page says ${S} lectures a week, ${w} read.`), {
		teacher: b,
		institution: x,
		periods: m,
		lessons: _,
		printed: S,
		problems: v
	};
}
// src/tt/polyfills.ts
function W(e) {
	let t = Math.trunc(e) || 0;
	return this[t < 0 ? this.length + t : t];
}
for (let e of [
	Array.prototype,
	String.prototype,
	Object.getPrototypeOf(Int8Array.prototype)
]) "at" in e || Object.defineProperty(e, "at", {
	value: W,
	writable: !0,
	configurable: !0
});
// src/tt/pdf.ts
var G = (e, t) => [
	e[0] * t[0] + e[2] * t[1],
	e[1] * t[0] + e[3] * t[1],
	e[0] * t[2] + e[2] * t[3],
	e[1] * t[2] + e[3] * t[3],
	e[0] * t[4] + e[2] * t[5] + e[4],
	e[1] * t[4] + e[3] * t[5] + e[5]
], K = (e, t, n) => [e[0] * t + e[2] * n + e[4], e[1] * t + e[3] * n + e[5]];
function q(e, t) {
	return e.flatMap((e) => {
		if (typeof e.str != "string" || !e.str.trim()) return [];
		let [n, r, i, a, o, s] = e.transform, c = Math.hypot(n, r) || 1, l = Math.hypot(i, a) || 1, u = [0, e.width].flatMap((u) => [0, e.height].map((e) => K(t, o + n / c * u + i / l * e, s + r / c * u + a / l * e))), d = u.map((e) => e[0]), f = u.map((e) => e[1]);
		return [{
			str: e.str,
			x0: Math.min(...d),
			y0: Math.min(...f),
			x1: Math.max(...d),
			y1: Math.max(...f),
			size: l * Math.hypot(t[2], t[3])
		}];
	});
}
function J(e, t, n, r) {
	let i = [], a = [], o = r, s = [], c = [0, 0], l = [0, 0], u = [
		n.stroke,
		n.closeStroke,
		n.fill,
		n.eoFill,
		n.fillStroke,
		n.eoFillStroke,
		n.closeFillStroke,
		n.closeEOFillStroke
	];
	for (let d = 0; d < e.length; d++) {
		let f = e[d], p = t[d];
		if (f === n.save) a.push(o);
		else if (f === n.restore) o = a.pop() ?? r;
		else if (f === n.transform) o = G(o, p);
		else if (f === n.paintFormXObjectBegin) a.push(o), p?.[0] && (o = G(o, p[0]));
		else if (f === n.paintFormXObjectEnd) o = a.pop() ?? r;
		else if (f === n.constructPath) {
			let [e, t] = p, r = 0, i = (e, t) => {
				let [n, r] = K(o, e[0], e[1]), [i, a] = K(o, t[0], t[1]);
				(Math.abs(n - i) < .6 || Math.abs(r - a) < .6) && s.push({
					x1: n,
					y1: r,
					x2: i,
					y2: a
				});
			};
			for (let a of e) if (a === n.moveTo) c = l = [t[r++], t[r++]];
			else if (a === n.lineTo) {
				let e = [t[r++], t[r++]];
				i(c, e), c = e;
			} else if (a === n.rectangle) {
				let [e, n, a, o] = [
					t[r++],
					t[r++],
					t[r++],
					t[r++]
				];
				i([e, n], [e + a, n]), i([e + a, n], [e + a, n + o]), i([e + a, n + o], [e, n + o]), i([e, n + o], [e, n]), c = l = [e, n];
			} else a === n.curveTo ? (r += 6, c = [t[r - 2], t[r - 1]]) : a === n.curveTo2 || a === n.curveTo3 ? (r += 4, c = [t[r - 2], t[r - 1]]) : a === n.closePath && (i(c, l), c = l);
		} else u.includes(f) ? (i.push(...s), s = []) : f === n.endPath && (s = []);
	}
	return i;
}
var Y = null;
function X() {
	return Y ?? (Y = (async () => {
		let [t, n] = await Promise.all([import("./pdf.min.js").then((t) => /* @__PURE__ */ e(t.default, 1)), import("./pdf.worker.min.js").then((t) => /* @__PURE__ */ e(t.default, 1))]);
		return globalThis.pdfjsWorker = n.default ?? n, t.default ?? t;
	})().catch((e) => {
		throw Y = null, e;
	})), Y;
}
async function Z(e, t) {
	let n = await X(), r = n.getDocument({
		data: new Uint8Array(e),
		isEvalSupported: !1,
		disableFontFace: !0
	}), i;
	try {
		i = await r.promise;
	} catch (e) {
		throw await r.destroy().catch(() => {}), e?.name === "PasswordException" ? Error("This PDF is locked with a password.") : Error("That file could not be opened as a PDF.");
	}
	let a = {
		pages: [],
		skipped: []
	};
	try {
		if (i.numPages > 400) throw Error("This PDF has more than 400 pages. Export only the teacher timetables.");
		for (let e = 1; e <= i.numPages; e++) {
			try {
				let t = await i.getPage(e), r = t.getViewport({ scale: 1 }), o = G([
					1,
					0,
					0,
					-1,
					0,
					r.height
				], r.transform), s = await t.getTextContent(), c = await t.getOperatorList(), l = U(q(s.items, o), J(c.fnArray, c.argsArray, n.OPS, o));
				"error" in l ? a.skipped.push({
					page: e,
					why: l.error
				}) : a.pages.push({
					...l,
					page: e
				}), t.cleanup();
			} catch {
				a.skipped.push({
					page: e,
					why: "This page could not be read."
				});
			}
			t?.(e, i.numPages), await new Promise((e) => setTimeout(e, 0));
		}
	} finally {
		await r.destroy().catch(() => {});
	}
	return a;
}
// src/core/qr.ts
var Q = (e) => e.toUpperCase().replace(/[^A-Z0-9]/g, "");
function $(e) {
	return [0x811c9dc5, 84696351].map((t) => {
		let n = t;
		for (let t = 0; t < e.length; t++) n = Math.imul(n ^ e.charCodeAt(t), 16777619);
		return (n >>> 0).toString(36);
	}).join("");
}
var ee = (e, t) => "c" + $([e, ...t.slice().sort()].map((e) => e.trim().toLowerCase().replace(/\s+/g, " ")).join("|"));
function te(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let r of T(e, t)) {
		let e = ee(r.subject, r.groups), t = c(r.subject), i = n.get(e);
		if (!i) {
			let a = r.groups.map(s).filter((e, t, n) => e && n.indexOf(e) === t);
			i = {
				id: e,
				name: [
					t.code,
					t.title,
					t.lab && !/\blab\b|practical/i.test(t.title) ? "(lab)" : ""
				].filter(Boolean).join(" "),
				detail: a.join(", "),
				slots: []
			}, n.set(e, i);
		}
		i.slots.push({
			day: r.day,
			start: r.start,
			end: r.end,
			room: r.room
		});
	}
	return [...n.values()].sort((e, t) => e.name.localeCompare(t.name) || e.detail.localeCompare(t.detail));
}
var ne = /^(s\.?\s?(no|#)|sr|serial|student|roll|reg|registration|sap|id|name)\b/i;
function re(e) {
	let t = [], n = [], r = {}, i = (e) => /^[A-Za-z0-9\-/._]+$/.test(e) && (e.match(/\d/g)?.length ?? 0) >= 3;
	for (let a of e.split(/\r?\n/)) {
		let e = a.trim();
		if (!e) continue;
		let o = e.split(/\t|,|;|\|/).map((e) => e.trim()).filter(Boolean);
		o.length > 1 && /^\d{1,3}[.)]?$/.test(o[0]) && (o = o.slice(1));
		let s = [], c = [];
		o.forEach((e) => {
			if (i(e)) return void s.push(e);
			e.split(/\s+/).forEach((e, t) => {
				i(e) ? s.push(e) : (t !== 0 || s.length || c.length || !/^\d{1,3}[.)]?$/.test(e)) && c.push(e);
			});
		});
		let [l = "", u = ""] = s, d = c.join(" ");
		if (!l) {
			ne.test(e) || n.push(e);
			continue;
		}
		let f = [Q(l), Q(u)].filter(Boolean);
		f.some((e) => r[e]) ? n.push(e) : (f.forEach((e) => r[e] = !0), t.push({
			no: l,
			reg: u,
			name: d || l
		}));
	}
	return {
		students: t,
		skipped: n
	};
}
// src/web/classpage.ts
async function ie(e, t) {
	let n = await Z(e, t), r = D("timetable.pdf", n.pages);
	if (!r.lessons.length) throw Error(n.skipped[0]?.why ?? "No lessons were found in that PDF.");
	let i = 0, a = O(void 0, r, "replace", () => `w${++i}`, 0);
	return {
		timetable: a,
		teachers: m(a, "teacher")
	};
}
export { te as classesFor, re as parseRoster, ie as readTimetable };
