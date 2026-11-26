// iOS 15.0 to 15.3 has no `.at()`, which the PDF reader uses. Imported before it.
function at(this: ArrayLike<unknown>, index: number) {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}

for (const target of [Array.prototype, String.prototype, Object.getPrototypeOf(Int8Array.prototype)]) {
  if (!('at' in target)) Object.defineProperty(target, 'at', { value: at, writable: true, configurable: true });
}
