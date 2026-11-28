import { n as e } from "./rolldown-runtime.js";
// \0@oxc-project+runtime@0.160.0/helpers/esm/checkPrivateRedeclaration.js
function t(e, t) {
	if (t.has(e)) throw TypeError("Cannot initialize the same private elements twice on an object");
}
e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/classPrivateFieldInitSpec.js
function n(e, n, r) {
	t(e, n), n.set(e, r);
}
var r = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/assertClassBrand.js
function i(e, t, n) {
	if (typeof e == "function" ? e === t : e.has(t)) return arguments.length < 3 ? t : n;
	throw TypeError("Private element is not present on this object");
}
var a = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/classPrivateFieldSet2.js
function o(e, t, n) {
	return e.set(i(e, t), n), n;
}
var s = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/classPrivateFieldGet2.js
function c(e, t) {
	return e.get(i(e, t));
}
var l = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/classPrivateMethodInitSpec.js
function u(e, n) {
	t(e, n), n.add(e);
}
var d = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/typeof.js
function f(e) {
	"@babel/helpers - typeof";
	return f = typeof Symbol == "function" && typeof Symbol.iterator == "symbol" ? function(e) {
		return typeof e;
	} : function(e) {
		return e && typeof Symbol == "function" && e.constructor === Symbol && e !== Symbol.prototype ? "symbol" : typeof e;
	}, f(e);
}
e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/toPrimitive.js
function p(e, t) {
	if (f(e) != "object" || !e) return e;
	var n;
	if (typeof Symbol < "u" && (n = e[Symbol.toPrimitive]) !== void 0) {
		var r = n.call(e, t || "default");
		if (f(r) != "object") return r;
		throw TypeError("@@toPrimitive must return a primitive value.");
	}
	return (t === "string" ? String : Number)(e);
}
var m = e((() => {}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/toPropertyKey.js
function h(e) {
	var t = p(e, "string");
	return f(t) == "symbol" ? t : t + "";
}
var g = e((() => {
	m();
}));
// \0@oxc-project+runtime@0.160.0/helpers/esm/defineProperty.js
function _(e, t, n) {
	return (t = h(t)) in e ? Object.defineProperty(e, t, {
		value: n,
		enumerable: !0,
		configurable: !0,
		writable: !0
	}) : e[t] = n, e;
}
var v = e((() => {
	g();
}));
export { c as a, s as c, n as d, r as f, d as i, i as l, v as n, l as o, u as r, o as s, _ as t, a as u };
